import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show kDebugMode;

class FirebaseAuthError implements Exception {
  const FirebaseAuthError(this.code);
  final String code;
}

typedef FirebaseTokens = ({String idToken, String refreshToken});

/// Debug-only Auth Emulator adapter through the local membership service.
class FirebaseAuth {
  FirebaseAuth({required Uri emulator, HttpClient? http})
    : _http = http ?? HttpClient(),
      _emulator = _checkEmulator(emulator);

  final Uri _emulator;
  final HttpClient _http;

  static Uri _checkEmulator(Uri uri) {
    if (!kDebugMode ||
        uri.scheme != 'http' ||
        !{'127.0.0.1', 'localhost', '10.0.2.2'}.contains(uri.host) ||
        uri.port != 8788 ||
        (uri.path.isNotEmpty && uri.path != '/') ||
        uri.userInfo.isNotEmpty ||
        uri.hasQuery ||
        uri.hasFragment) {
      throw ArgumentError('The Auth emulator requires a debug loopback origin');
    }
    return uri;
  }

  Future<FirebaseTokens> register(String email, String password) =>
      _credentials('signUp', email, password);

  Future<FirebaseTokens> signIn(String email, String password) =>
      _credentials('signInWithPassword', email, password);

  Future<FirebaseTokens> _credentials(
    String operation,
    String email,
    String password,
  ) async => _tokens(
    await _account(operation, {
      'email': email,
      'password': password,
      'returnSecureToken': true,
    }),
  );

  Future<void> requestVerification(String idToken) async {
    await _account('sendOobCode', {
      'requestType': 'VERIFY_EMAIL',
      'idToken': idToken,
    });
  }

  Future<void> verifyEmail(String code) async {
    await _account('update', {'oobCode': code});
  }

  Future<void> requestPasswordReset(String email) async {
    await _account('sendOobCode', {
      'requestType': 'PASSWORD_RESET',
      'email': email,
    });
  }

  Future<void> resetPassword(String code, String password) async {
    await _account('resetPassword', {'oobCode': code, 'newPassword': password});
  }

  Future<FirebaseTokens> refresh(String token) async {
    final response = await _post(
      _uri('securetoken.googleapis.com', '/v1/token'),
      Uri(
        queryParameters: {
          'grant_type': 'refresh_token',
          'refresh_token': token,
        },
      ).query,
      ContentType('application', 'x-www-form-urlencoded', charset: 'utf-8'),
    );
    return _tokens(response, id: 'id_token', refresh: 'refresh_token');
  }

  Uri _uri(String host, String path) =>
      _emulator.replace(path: '/auth/$host$path');

  Future<Map<String, Object?>> _account(
    String action,
    Map<String, Object?> body,
  ) => _post(
    _uri('identitytoolkit.googleapis.com', '/v1/accounts:$action'),
    jsonEncode(body),
    ContentType.json,
  );

  Future<Map<String, Object?>> _post(
    Uri uri,
    String body,
    ContentType contentType,
  ) async {
    const timeout = Duration(seconds: 8);
    final request = await _http.postUrl(uri).timeout(timeout);
    request.followRedirects = false;
    request.headers.contentType = contentType;
    request.add(utf8.encode(body));
    final response = await request.close().timeout(
      timeout,
      onTimeout: () {
        request.abort();
        throw const FirebaseAuthError('timeout');
      },
    );
    final result = BytesBuilder();
    await for (final bytes in response.timeout(timeout)) {
      if (result.length + bytes.length > 32000) {
        throw const FirebaseAuthError('invalid_response');
      }
      result.add(bytes);
    }
    try {
      final value = jsonDecode(utf8.decode(result.takeBytes()));
      if (value is! Map<String, Object?>) {
        throw const FirebaseAuthError('invalid_response');
      }
      if (response.statusCode != 200) {
        final error = value['error'];
        final message = error is Map<String, Object?> ? error['message'] : null;
        throw FirebaseAuthError(
          message is String && RegExp(r'^[A-Z0-9_]{1,60}$').hasMatch(message)
              ? message
              : 'provider_rejected',
        );
      }
      return value;
    } on FormatException {
      throw const FirebaseAuthError('invalid_response');
    }
  }

  FirebaseTokens _tokens(
    Map<String, Object?> response, {
    String id = 'idToken',
    String refresh = 'refreshToken',
  }) {
    final identity = response[id], renewal = response[refresh];
    if (identity is! String ||
        identity.isEmpty ||
        renewal is! String ||
        renewal.isEmpty) {
      throw const FirebaseAuthError('invalid_tokens');
    }
    return (idToken: identity, refreshToken: renewal);
  }

  void close() => _http.close(force: true);
}
