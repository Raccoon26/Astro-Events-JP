import 'dart:convert';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../store.dart';

class PrivateDocuments {
  PrivateDocuments(
    this.database,
    this.namespace, {
    FlutterSecureStorage? storage,
  }) : _storage = storage ?? const FlutterSecureStorage();

  final FoundationDatabase database;
  final String namespace;
  final FlutterSecureStorage _storage;
  final _pendingKeys = <String, Future<SecretKey?>>{};
  final _cipher = AesGcm.with256bits();

  String _slot(String owner) => '$namespace.key.$owner';
  List<int> _context(String owner, String name) =>
      utf8.encode(jsonEncode([namespace, owner, name]));

  Future<SecretKey?> _key(String owner, {required bool create}) async {
    final present = await _storage.read(key: _slot(owner));
    if (present != null) return SecretKey(base64Decode(present));
    if (!create) return null;
    return _pendingKeys.putIfAbsent(owner, () async {
      try {
        final current = await _storage.read(key: _slot(owner));
        if (current != null) return SecretKey(base64Decode(current));
        final key = await _cipher.newSecretKey();
        await _storage.write(
          key: _slot(owner),
          value: base64Encode(await key.extractBytes()),
        );
        return key;
      } finally {
        _pendingKeys.remove(owner);
      }
    });
  }

  Future<void> save(String owner, String name, List<int> value) async {
    final secret = (await _key(owner, create: true))!;
    final sealed = await _cipher.encrypt(
      value,
      secretKey: secret,
      aad: _context(owner, name),
    );
    await database.save(owner, name, base64Encode(sealed.concatenation()));
  }

  Future<Uint8List?> read(String owner, String name) async {
    final stored = await database.read(owner, name);
    if (stored == null) return null;
    final key = await _key(owner, create: false);
    if (key == null) return null;
    final sealed = SecretBox.fromConcatenation(
      base64Decode(stored),
      nonceLength: 12,
      macLength: 16,
    );
    return Uint8List.fromList(
      await _cipher.decrypt(sealed, secretKey: key, aad: _context(owner, name)),
    );
  }

  Future<void> purge(String owner) async {
    await _pendingKeys[owner];
    await _storage.delete(key: _slot(owner));
    await database.purge(owner);
  }
}
