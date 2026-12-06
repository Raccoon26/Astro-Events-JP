import 'dart:typed_data';

import 'package:drift/native.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/features/firebase_auth.dart';
import 'package:hoshizora_hiroba/features/member_session.dart';
import 'package:hoshizora_hiroba/features/vault.dart';
import 'package:hoshizora_hiroba/membership/client.dart';
import 'package:hoshizora_hiroba/store.dart';
import 'package:image/image.dart' as image;

class WidgetMember extends CommunityClient {
  WidgetMember(FoundationDatabase db, {bool signedIn = true, bool allow = true})
    : _signedIn = signedIn,
      super(
        MemberSession(
          origin: origin,
          firebase: FirebaseAuth(emulator: origin),
          namespace: isolatedNamespace,
        ),
        PrivateDocuments(db, isolatedNamespace),
      ) {
    if (signedIn) {
      me = {
        ...person,
        'accepted': allow,
        'email': 'sample@example.invalid',
        'version': 'r06-isolated-v1',
      };
    }
  }
  static final origin = Uri.parse('http://127.0.0.1:8788');
  static const id = '11111111-1111-4111-8111-111111111111';
  static const imageId = '22222222-2222-4222-8222-222222222222';
  static const person = {'id': id, 'name': '星を見る人', 'bio': '天体観察の記録'};
  bool _signedIn;
  final sent = <RecordMap>[];

  @override
  String? get owner => _signedIn ? id : null;
  @override
  Future<void> refreshMe() async {}
  @override
  Future<void> signIn(String email, String password) async {
    _signedIn = true;
    me = {...person, 'accepted': true, 'email': email};
    invalidateContent();
  }

  @override
  Future<void> signOut() async {
    _signedIn = false;
    me = null;
    invalidateContent();
  }

  @override
  Future<void> consent() async {
    me = {...person, 'accepted': true};
    invalidateContent();
  }

  @override
  Future<RecordMap> read(String path, {Map<String, String>? query}) async {
    if (path == '/v1/posts/1') return samplePost('board');
    if (path == '/v1/posts/2') return samplePost('gallery');
    return {'items': <RecordMap>[], 'next': null};
  }

  @override
  Future<RecordMap> posts({
    required String kind,
    String? board,
    String? cursor,
    String? query,
    String? tag,
    bool popular = false,
    bool saved = false,
    String? author,
  }) async => {
    'items': [samplePost(kind)],
    'next': null,
  };
  @override
  Future<RecordMap> write(
    String method,
    String path, {
    RecordMap? body,
    String? key,
    int? revision,
  }) async {
    sent.add({
      'method': method,
      'path': path,
      'body': body,
      'key': key,
      'revision': revision,
    });
    return {'id': 3};
  }

  @override
  Future<RecordMap?> draft(String key) async => null;
  @override
  Future<void> saveDraft(String key, RecordMap data) async {}
  @override
  Future<Uint8List> photo(String id, {bool full = false}) async {
    final sky = image.Image(width: 350, height: 210);
    for (final p in sky) {
      final x = (p.x - 160).abs(),
          y = (p.y - 104).abs(),
          base = x + y < 65 ? 27 : 8;
      final star = (p.x * 13 + p.y * 47 + p.x * p.y) % 251 == 0 ? 145 : 0;
      p.setRgb(base + star, base + star, base + star + 13);
    }
    return Uint8List.fromList(image.encodeJpg(sky));
  }
}

RecordMap samplePost(String kind) => {
  'id': kind == 'gallery' ? 2 : 1,
  'member': WidgetMember.id,
  'kind': kind,
  'board': 'observation',
  'title': kind == 'gallery' ? '冬のアンドロメダ（合成）' : 'はじめての星空観察',
  'body': kind == 'gallery'
      ? '表示を検証するための合成画像です。'
      : '双眼鏡で見た星空について、気づいたことを共有します。',
  'score': 2,
  'liked': false,
  'saved': false,
  'revision': 1,
  'author': '星を見る人',
  'tags': ['星空', '観測報告'],
  'shooting': kind == 'gallery'
      ? <String, Object?>{'catalog': 'M 31', 'object': 'アンドロメダ銀河'}
      : <String, Object?>{},
  'photos': kind == 'gallery'
      ? [
          {'id': WidgetMember.imageId, 'width': 350, 'height': 210},
        ]
      : <RecordMap>[],
};

({FoundationDatabase db, WidgetMember client}) membershipFixture({
  bool allow = true,
  bool signedIn = true,
}) {
  FlutterSecureStorage.setMockInitialValues({});
  final db = FoundationDatabase(NativeDatabase.memory());
  final client = WidgetMember(db, allow: allow, signedIn: signedIn);
  addTearDown(db.close);
  addTearDown(client.dispose);
  return (db: db, client: client);
}
