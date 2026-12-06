import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path_provider/path_provider.dart';

/// App storage is acquired lazily and SQLite operations run off the UI isolate.
class FoundationDatabase extends GeneratedDatabase {
  FoundationDatabase(super.executor);

  factory FoundationDatabase.local(String namespace) {
    if (!RegExp(r'^[a-z0-9.]+$').hasMatch(namespace)) {
      throw ArgumentError('Invalid database namespace');
    }
    return FoundationDatabase(
      LazyDatabase(() async {
        final directory = await getApplicationSupportDirectory();
        return NativeDatabase.createInBackground(
          File('${directory.path}/$namespace.sqlite'),
        );
      }),
    );
  }

  @override
  int get schemaVersion => 2;

  @override
  Iterable<TableInfo> get allTables => const [];

  @override
  MigrationStrategy get migration => MigrationStrategy(
    onCreate: (_) => customStatement(
      'CREATE TABLE documents(owner TEXT NOT NULL,key TEXT NOT NULL,'
      'value TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,'
      'PRIMARY KEY(owner,key))',
    ),
    onUpgrade: (_, from, to) async {
      if (from != 1 || to != 2) throw StateError('Unknown schema');
      await customStatement(
        'ALTER TABLE documents ADD COLUMN revision INTEGER NOT NULL DEFAULT 0',
      );
    },
    beforeOpen: (_) => customStatement('PRAGMA secure_delete=ON'),
  );

  Future<String?> read(String owner, String key) async {
    return (await customSelect(
      'SELECT value FROM documents WHERE owner=? AND key=?',
      variables: [Variable(owner), Variable(key)],
    ).getSingleOrNull())?.read<String>('value');
  }

  Future<void> save(String owner, String key, String value) => customStatement(
    'INSERT INTO documents(owner,key,value) VALUES (?,?,?) ON CONFLICT(owner,key) '
    'DO UPDATE SET value=excluded.value, revision=revision+1',
    [owner, key, value],
  );

  Future<void> remove(String owner, String key) => customStatement(
    'DELETE FROM documents WHERE owner=? AND key=?',
    [owner, key],
  );

  Future<void> purge(String owner) =>
      customStatement('DELETE FROM documents WHERE owner=?', [owner]);
}
