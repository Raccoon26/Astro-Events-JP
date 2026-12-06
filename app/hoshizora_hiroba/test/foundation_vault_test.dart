// ignore_for_file: avoid_relative_lib_imports

import 'package:drift/native.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import '../lib/features/vault.dart';
import '../lib/store.dart';

void main() {
  test('protected documents are bound to app, account and record', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final database = FoundationDatabase(NativeDatabase.memory());
    addTearDown(database.close);
    final first = PrivateDocuments(database, 'dev.example.first');
    final second = PrivateDocuments(database, 'dev.example.second');

    await first.save('alice', 'draft', [1, 2, 3]);
    expect(await first.read('alice', 'draft'), [1, 2, 3]);
    expect(await second.read('alice', 'draft'), isNull);
    expect(await first.read('bob', 'draft'), isNull);

    final copied = (await database.read('alice', 'draft'))!;
    await first.save('bob', 'draft', [4]);
    await database.save('bob', 'draft', copied);
    await expectLater(first.read('bob', 'draft'), throwsA(isA<Exception>()));

    await database.save('alice', 'different', copied);
    await expectLater(
      first.read('alice', 'different'),
      throwsA(isA<Exception>()),
    );
    await first.purge('alice');
    expect(await first.read('alice', 'draft'), isNull);
    await database.save('alice', 'draft', copied);
    expect(await first.read('alice', 'draft'), isNull);
  });
}
