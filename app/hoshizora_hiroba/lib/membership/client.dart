import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app.dart';
import '../features/firebase_auth.dart';
import '../features/member_session.dart';
import '../features/network.dart';
import '../features/photo_processing.dart';
import '../features/vault.dart';

typedef RecordMap = Map<String, Object?>;
const isolatedNamespace = 'dev.raccoon26.hoshizorahiroba.r06';
const photoNamespace = 'dev.raccoon26.hoshizorahiroba';

final communityProvider = Provider<CommunityClient?>((ref) {
  const host = String.fromEnvironment('HIROBA_LOCAL_COMMUNITY');
  if (!kDebugMode || !const {'127.0.0.1', '10.0.2.2'}.contains(host)) {
    return null;
  }
  final origin = Uri(scheme: 'http', host: host, port: 8788);
  final firebase = FirebaseAuth(emulator: origin);
  final session = MemberSession(
    origin: origin,
    firebase: firebase,
    namespace: isolatedNamespace,
  );
  final client = CommunityClient(
    session,
    PrivateDocuments(ref.watch(databaseProvider), isolatedNamespace),
  );
  ref.onDispose(client.dispose);
  return client;
});

String newRequestKey() {
  final rng = Random.secure();
  return List.generate(
    20,
    (_) => rng.nextInt(256).toRadixString(16).padLeft(2, '0'),
  ).join();
}

class CommunityClient extends ChangeNotifier {
  CommunityClient(this.session, this.vault) {
    _listener = session.changes.listen((_) {
      _clearProjection();
    });
    unawaited(_restore());
  }
  final MemberSession session;
  final PrivateDocuments vault;
  late final StreamSubscription<MemberContext?> _listener;
  Future<void> _draftQueue = Future.value();
  RecordMap? me;
  Object? restoreIssue;
  bool restoring = true;
  bool _closed = false;
  int _generation = 0;
  int dataRevision = 0;

  String? get owner => session.account;
  bool get consented => me?['accepted'] == true;
  FirebaseAuth get auth => session.firebase;

  Future<void> _restore() async {
    try {
      await session.restore();
      if (owner != null) await refreshMe();
    } on Object catch (err) {
      restoreIssue = err;
    } finally {
      restoring = false;
      if (!_closed) notifyListeners();
    }
  }

  void _clearProjection() {
    _generation++;
    me = null;
    invalidateContent();
  }

  void invalidateContent() {
    dataRevision++;
    PaintingBinding.instance.imageCache.clear();
    PaintingBinding.instance.imageCache.clearLiveImages();
    if (!_closed) notifyListeners();
  }

  Future<void> refreshMe() async {
    final generation = _generation;
    final value = await read('/v1/me');
    if (generation != _generation || _closed) return;
    me = value;
    restoreIssue = null;
    notifyListeners();
  }

  Future<void> signIn(String email, String password) async {
    await session.signIn(email.toLowerCase(), password);
    await refreshMe();
  }

  Future<void> signOut() async {
    await session.logout();
  }

  Future<void> removeAccount(String password) async {
    final id = owner, email = me?['email'];
    if (id == null || email is! String) throw const ApiFailure(ApiIssue.signIn);
    await session.deleteAccount(email, password);
    await _draftQueue;
    await vault.purge(id);
  }

  Future<void> consent() async {
    await write(
      'PUT',
      '/v1/me/terms',
      body: {'version': me?['version'], 'terms': true, 'privacy': true},
    );
    await refreshMe();
  }

  Future<RecordMap> read(String path, {Map<String, String>? query}) =>
      _guard(() => session.client.read(path, query: query, protected: true));

  Future<RecordMap> write(
    String method,
    String path, {
    RecordMap? body,
    String? key,
    int? revision,
  }) => _guard(
    () => session.client.write(
      method,
      path,
      body: body,
      headers: {
        'idempotency-key': ?key,
        if (revision != null) 'if-match': '"$revision"',
      },
    ),
  );

  Future<T> _guard<T>(Future<T> Function() action) async {
    final generation = _generation;
    try {
      final result = await action();
      if (generation != _generation || _closed) {
        throw const ApiFailure(ApiIssue.cancelled);
      }
      return result;
    } on ApiFailure catch (error) {
      if (error.issue == ApiIssue.signIn &&
          owner != null &&
          generation == _generation) {
        await session.logout();
      }
      rethrow;
    }
  }

  Future<RecordMap> posts({
    required String kind,
    String? board,
    String? cursor,
    String? query,
    String? tag,
    bool popular = false,
    bool saved = false,
    String? author,
  }) => read(
    '/v1/posts',
    query: {
      'kind': kind,
      'board': ?board,
      'cursor': ?cursor,
      'q': ?query,
      'tag': ?tag,
      'member': ?author,
      if (popular) 'order': 'popular',
      if (saved) 'saved': '1',
    },
  );

  Future<Uint8List> photo(String id, {bool full = false}) {
    if (!RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$')
        .hasMatch(id)) {
      throw const ApiFailure(ApiIssue.invalidResponse);
    }
    return _guard(
      () => session.client.readBytes(
        '/v1/photos/$id/${full ? 'full' : 'thumb'}',
        maxBytes: full ? 800000 : 90000,
      ),
    );
  }

  Future<String> upload(
    ProcessedPhoto picture,
    String purpose, {
    TransferCancel? cancel,
    void Function(double)? progress,
  }) async {
    final header = ByteData(4)..setUint32(0, picture.full.length);
    final payload = BytesBuilder(copy: false)
      ..add(header.buffer.asUint8List())
      ..add(picture.full)
      ..add(picture.thumb);
    final result = await _guard(
      () => session.client.write(
        'POST',
        '/v1/uploads/$purpose',
        upload: payload.takeBytes(),
        cancel: cancel,
        onUploadProgress: progress,
      ),
    );
    final id = result['id'];
    if (id is! String || id.isEmpty) {
      throw const ApiFailure(ApiIssue.invalidResponse);
    }
    return id;
  }

  Future<RecordMap?> draft(String key) async {
    final id = owner;
    if (id == null) return null;
    final saved = await vault.read(id, 'draft.$key');
    if (saved == null || owner != id) return null;
    final value = jsonDecode(utf8.decode(saved));
    return value is RecordMap ? value : null;
  }

  Future<void> saveDraft(String key, RecordMap draft) {
    final id = owner;
    if (id == null) return Future.value();
    final operation = _draftQueue.then((_) async {
      if (owner == id && !_closed) {
        await vault.save(id, 'draft.$key', utf8.encode(jsonEncode(draft)));
      }
    });
    _draftQueue = operation.then<void>(
      (_) {},
      onError: (Object _, StackTrace _) {},
    );
    return operation;
  }

  @override
  void dispose() {
    _closed = true;
    unawaited(_listener.cancel());
    session.close();
    super.dispose();
  }
}

List<RecordMap> records(Object? input) {
  if (input is! List) throw const ApiFailure(ApiIssue.invalidResponse);
  return List.unmodifiable(
    input.map((item) {
      if (item is! RecordMap) throw const ApiFailure(ApiIssue.invalidResponse);
      return item;
    }),
  );
}

String communityError(Object? issue) {
  if (issue is PhotoProblem) return '写真を読み込めませんでした。形式や容量をご確認ください。';
  if (issue is FirebaseAuthError) {
    return switch (issue.code) {
      'EMAIL_EXISTS' => 'このメールアドレスはすでに登録されています。',
      'WEAK_PASSWORD' => '8文字以上のパスワードを入力してください。',
      'INVALID_OOB_CODE' || 'EXPIRED_OOB_CODE' => '確認コードが無効か、期限切れです。',
      _ => '認証を完了できませんでした。ログイン情報と確認コードをご確認ください。',
    };
  }
  if (issue is ApiFailure) {
    if (issue.reason == 'provider_rejected') return '先にメールアドレスの確認を完了してください。';
    if (issue.reason == 'stale_revision' ||
        issue.reason == 'idempotency_conflict') {
      return '別の変更が保存されています。入力を残したまま最新の内容を確認してください。';
    }
    if (issue.reason == 'gallery_photo_required') return 'ギャラリーには写真が1枚以上必要です。';
    if (issue.reason == 'photo_quarantined') return 'この写真は検証を通過できませんでした。';
    if (issue.reason == 'upload_pending') return '写真を確認しています。少し待ってから再試行してください。';
    return switch (issue.issue) {
      ApiIssue.signIn || ApiIssue.forbidden => 'ログイン状態またはアクセス権をご確認ください。',
      ApiIssue.budget => '現在は新しい保存やアップロードを受け付けていません。',
      ApiIssue.maintenance ||
      ApiIssue.unavailable ||
      ApiIssue.network => '接続できません。通信状況を確認して、もう一度お試しください。',
      ApiIssue.notFound || ApiIssue.gone => '項目が見つからないか、公開範囲が変わりました。',
      ApiIssue.rateLimited => '操作が集中しています。少し待ってからお試しください。',
      _ => '入力を確認して、もう一度お試しください。',
    };
  }
  return '操作を完了できませんでした。少し待ってからお試しください。';
}
