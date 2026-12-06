import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:drift/native.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/features/firebase_auth.dart';
import 'package:hoshizora_hiroba/features/member_session.dart';
import 'package:hoshizora_hiroba/features/network.dart';
import 'package:hoshizora_hiroba/features/vault.dart';
import 'package:hoshizora_hiroba/membership/client.dart';
import 'package:hoshizora_hiroba/store.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  test('Flutter client registers, exchanges, restores and deletes an isolated identity', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final origin = Uri.parse('http://127.0.0.1:8788');
    final namespace = '$isolatedNamespace.test';
    final rng = Random.secure();
    String opaque() => List.generate(
      16,
      (_) => rng.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
    final email = 'flutter-${opaque()}@example.invalid', password = opaque();
    final http = HttpClient();
    addTearDown(() => http.close(force: true));
    final auth = FirebaseAuth(emulator: origin);
    final session = MemberSession(
      origin: origin,
      firebase: auth,
      namespace: namespace,
    );
    final db = FoundationDatabase(NativeDatabase.memory());
    final vault = PrivateDocuments(db, namespace);
    final client = CommunityClient(session, vault);
    addTearDown(db.close);
    addTearDown(client.dispose);
    final signed = await auth.register(email, password);
    await expectLater(
      client.signIn(email, password),
      throwsA(isA<ApiFailure>()),
    );
    await auth.requestVerification(signed.idToken);
    final request = await http.getUrl(
      Uri.http(
        '127.0.0.1:9099',
        '/emulator/v1/projects/demo-hoshizora-r06/oobCodes',
      ),
    );
    request.followRedirects = false;
    final listing = jsonDecode(
      await utf8.decoder.bind(await request.close()).join(),
    ) as RecordMap;
    final code =
        records(listing['oobCodes'])
                .where(
                  (row) =>
                      row['email'] == email &&
                      row['requestType'] == 'VERIFY_EMAIL',
                )
                .last['oobCode']
            as String;
    await auth.verifyEmail(code);
    await client.signIn(email, password);
    expect(client.consented, isFalse);
    await client.consent();
    final result = await client.write(
      'POST',
      '/v1/posts',
      key: newRequestKey(),
      body: {
        'title': '統合試験の観測記録',
        'body': '合成データで動作を確認しています。',
        'kind': 'board',
        'board': 'observation',
      },
    );
    expect(result['id'], isA<int>());
    await client.saveDraft('project', {'title': '保存データ'});
    final restored = MemberSession(
      origin: origin,
      firebase: FirebaseAuth(emulator: origin),
      namespace: namespace,
    );
    addTearDown(restored.close);
    await restored.restore();
    expect(restored.account, client.owner);
    final who = client.owner!;
    await client.removeAccount(password);
    expect(client.owner, isNull);
    expect(await vault.read(who, 'draft.project'), isNull);
    await expectLater(
      restored.client.read('/v1/me', protected: true),
      throwsA(isA<ApiFailure>()),
    );
  }, timeout: const Timeout(Duration(seconds: 30)));
}
