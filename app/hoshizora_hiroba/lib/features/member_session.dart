import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'firebase_auth.dart';
import 'network.dart';

typedef MemberContext = ({String member, String session});

class MemberSession {
  MemberSession({
    required Uri origin,
    required this.firebase,
    required this.namespace,
    FlutterSecureStorage? storage,
    DateTime Function()? clock,
  }) : _storage = storage ?? const FlutterSecureStorage(),
       _clock = clock ?? DateTime.now {
    _api = ApiClient(origin, tokenSource: () async => _current?.access);
    client = ApiClient(origin, tokenSource: accessToken);
  }

  final FirebaseAuth firebase;
  final String namespace;
  final FlutterSecureStorage _storage;
  final DateTime Function() _clock;
  late final ApiClient _api;
  late final ApiClient client;
  Future<void> _pending = Future.value();
  _Session? _current;
  final _changes = StreamController<MemberContext?>.broadcast(sync: true);
  Stream<MemberContext?> get changes => _changes.stream;
  MemberContext? get context {
    final current = _current;
    return current == null
        ? null
        : (member: current.member, session: current.id);
  }

  String? get account => _current?.member;
  String? get sessionId => _current?.id;
  String get _slot => '$namespace.member-session.v1';

  Future<T> _serial<T>(Future<T> Function() action) {
    final operation = _pending.then((_) => action());
    _pending = operation.then<void>(
      (_) {},
      onError: (Object _, StackTrace _) {},
    );
    return operation;
  }

  Future<void> restore() => _serial(() async {
    final saved = await _storage.read(key: _slot);
    if (saved == null) return;
    final previous = context;
    try {
      _current = _Session.from(jsonDecode(saved) as Map<String, Object?>);
    } on Object {
      await _clear();
      return;
    }
    await _refreshWhenNeeded();
    try {
      await _api.read('/v1/me', protected: true);
      if (!_changes.isClosed && previous != context) _changes.add(context);
    } on ApiFailure catch (error) {
      if (_credentialsRejected(error)) await _clear();
      rethrow;
    }
  });

  /// Switch accounts only after the new identity passes the server exchange.
  Future<void> signIn(String email, String password) => _serial(() async {
    final tokens = await firebase.signIn(email, password);
    final next = await _exchange(tokens);
    if (_current != null) {
      try {
        await _api.write('DELETE', '/v1/session');
      } on ApiFailure catch (error) {
        if (!_credentialsRejected(error)) rethrow;
      }
    }
    await _save(next);
  });

  Future<String?> accessToken() => _serial(() async {
    await _refreshWhenNeeded();
    return _current?.access;
  });

  Future<void> logout({bool everywhere = false}) => _serial(() async {
    if (_current == null) return;
    try {
      if (everywhere) await _refreshWhenNeeded();
      await _api.write(
        'DELETE',
        everywhere ? '/v1/session/all' : '/v1/session',
      );
    } on ApiFailure catch (error) {
      if (everywhere || !_credentialsRejected(error)) rethrow;
    } finally {
      if (!everywhere) await _clear();
    }
    if (everywhere) await _clear();
  });

  Future<void> deleteAccount(String email, String password) =>
      _serial(() async {
        await _refreshWhenNeeded();
        if (_current == null) throw const ApiFailure(ApiIssue.signIn);
        final fresh = await firebase.signIn(email, password);
        await _api.write('DELETE', '/v1/me', body: {'idToken': fresh.idToken});
        await _clear();
      });

  Future<void> _refreshWhenNeeded() async {
    final current = _current;
    if (current == null ||
        current.expires > _clock().millisecondsSinceEpoch + 30000) {
      return;
    }
    try {
      final next = current.expires > _clock().millisecondsSinceEpoch
          ? _Session.from({
              ...await _api.write('POST', '/v1/session/refresh'),
              'refresh': current.refresh,
            })
          : await _exchange(await firebase.refresh(current.refresh));
      if (next.member != current.member) {
        await _clear();
        throw const ApiFailure(ApiIssue.signIn);
      }
      await _save(next);
    } on ApiFailure catch (error) {
      if (_credentialsRejected(error)) await _clear();
      rethrow;
    } on FirebaseAuthError catch (error) {
      if (const {
        'USER_DISABLED',
        'USER_NOT_FOUND',
        'INVALID_REFRESH_TOKEN',
        'TOKEN_EXPIRED',
      }.contains(error.code)) {
        await _clear();
      }
      rethrow;
    }
  }

  bool _credentialsRejected(ApiFailure failure) =>
      failure.issue == ApiIssue.signIn || failure.issue == ApiIssue.forbidden;

  Future<_Session> _exchange(FirebaseTokens tokens) async => _Session.from({
    ...await _api.write(
      'POST',
      '/v1/session/firebase',
      body: {'idToken': tokens.idToken},
    ),
    'refresh': tokens.refreshToken,
  });

  Future<void> _save(_Session session) async {
    await _storage.write(key: _slot, value: jsonEncode(session.toJson()));
    final previous = context;
    _current = session;
    if (!_changes.isClosed && previous != context) _changes.add(context);
  }

  Future<void> _clear() async {
    final previous = context;
    _current = null;
    if (!_changes.isClosed && previous != null) _changes.add(null);
    await _storage.delete(key: _slot);
  }

  void close() {
    unawaited(_changes.close());
    _api.close();
    client.close();
    firebase.close();
  }
}

class _Session {
  _Session.from(Map<String, Object?> value)
    : access = value['access'] as String,
      member = value['id'] as String,
      id = value['sessionId'] as String,
      expires = value['expires'] as int,
      refresh = value['refresh'] as String;

  final String access, member, id, refresh;
  final int expires;

  Map<String, Object?> toJson() => {
    'access': access,
    'id': member,
    'sessionId': id,
    'expires': expires,
    'refresh': refresh,
  };
}
