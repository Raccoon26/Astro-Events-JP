import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';

enum ApiIssue {
  network,
  invalidResponse,
  signIn,
  forbidden,
  notFound,
  gone,
  rateLimited,
  maintenance,
  budget,
  unavailable,
  cancelled,
}

class ApiFailure implements Exception {
  const ApiFailure(
    this.issue, {
    this.retryAfter,
    this.requestId,
    this.marker,
    this.markerItem,
    this.markerRevision,
    this.reason,
  });
  final ApiIssue issue;
  final Duration? retryAfter;
  final String? requestId;
  final String? marker;
  final String? markerItem;
  final int? markerRevision;
  final String? reason;
}

typedef TokenSource = Future<String?> Function();

class ApiScope {
  int _generation = 0;

  void invalidate() => _generation++;
}

class PublicRevision {
  const PublicRevision._(
    this._owner,
    this._uri,
    this._scope,
    this._generation,
    this._tag,
  );
  final ApiClient _owner;
  final Uri _uri;
  final ApiScope _scope;
  final int _generation;
  final String _tag;
}

class ApiReply {
  const ApiReply(
    this.status,
    this.body, {
    this.retryAfter,
    this.requestId,
    this.etag,
  });
  final int status;
  final String body;
  final String? retryAfter;
  final String? requestId;
  final String? etag;
}

class ByteReply {
  const ByteReply(
    this.status,
    this.body, {
    this.retryAfter,
    this.requestId,
    this.contentRange,
    this.etag,
  });
  final int status;
  final Uint8List body;
  final String? retryAfter, requestId, contentRange, etag;
}

class TransferCancel {
  bool cancelled = false;
  void Function()? _abort;
  void cancel() {
    cancelled = true;
    _abort?.call();
  }
}

abstract interface class ApiTransport {
  Future<ApiReply> get(Uri uri, {String? token});
  void close();
}

abstract interface class PublicConditionalTransport implements ApiTransport {
  Future<ApiReply> getPublic(Uri uri, {String? ifNoneMatch});
}

class IoApiTransport implements PublicConditionalTransport {
  IoApiTransport(
    this.timeout, {
    SecurityContext? securityContext,
    this._defaultHeaders = const {},
  }) : _client = (HttpClient(context: securityContext)
         ..connectionTimeout = timeout);
  final Duration timeout;
  final HttpClient _client;
  final Map<String, String> _defaultHeaders;

  @override
  Future<ApiReply> get(Uri uri, {String? token}) =>
      send(uri, 'GET', token: token);

  @override
  Future<ApiReply> getPublic(Uri uri, {String? ifNoneMatch}) =>
      send(uri, 'GET', headers: {'If-None-Match': ?ifNoneMatch});

  Future<ApiReply> send(
    Uri uri,
    String method, {
    String? token,
    Map<String, String> headers = const {},
    Map<String, Object?>? body,
    String? form,
    int maxReplyBytes = 262_144,
  }) async {
    final result = await binary(
      uri,
      method,
      token: token,
      headers: headers,
      body: body,
      form: form,
      maxReplyBytes: maxReplyBytes,
    );
    return ApiReply(
      result.status,
      utf8.decode(result.body, allowMalformed: true),
      retryAfter: result.retryAfter,
      requestId: result.requestId,
      etag: result.etag,
    );
  }

  Future<ByteReply> binary(
    Uri uri,
    String method, {
    String? token,
    Map<String, String> headers = const {},
    Map<String, Object?>? body,
    String? form,
    Uint8List? upload,
    Stream<List<int>>? uploadStream,
    int? uploadLength,
    String uploadMime = 'application/octet-stream',
    Duration? transferTimeout,
    int maxReplyBytes = 800000,
    TransferCancel? cancel,
    void Function(double)? progress,
  }) async {
    HttpClientRequest? request;
    var timedOut = false;
    Future<ByteReply> operation() async {
      final outgoing = await _client.openUrl(method, uri);
      request = outgoing;
      if (timedOut || cancel?.cancelled == true) {
        outgoing.abort();
        throw TimeoutException('Request timed out');
      }
      cancel?._abort = outgoing.abort;
      outgoing.followRedirects = false;
      outgoing.headers.set('accept', 'application/json');
      if (token != null) outgoing.headers.set('authorization', 'Bearer $token');
      headers.forEach(outgoing.headers.set);
      _defaultHeaders.forEach(outgoing.headers.set);
      if (uploadStream != null && uploadLength != null) {
        outgoing.headers.contentType = ContentType.parse(uploadMime);
        outgoing.contentLength = uploadLength;
        var sent = 0;
        await for (final chunk in uploadStream) {
          if (cancel?.cancelled == true || sent + chunk.length > uploadLength) {
            outgoing.abort();
            throw const ApiFailure(ApiIssue.cancelled);
          }
          outgoing.add(chunk);
          await outgoing.flush();
          sent += chunk.length;
          progress?.call(sent / uploadLength);
        }
        if (sent != uploadLength) {
          outgoing.abort();
          throw const ApiFailure(ApiIssue.invalidResponse);
        }
      } else if (upload != null) {
        outgoing.headers.contentType = ContentType.parse(uploadMime);
        outgoing.contentLength = upload.length;
        const step = 64 * 1024;
        for (var start = 0; start < upload.length; start += step) {
          if (cancel?.cancelled == true) {
            throw const ApiFailure(ApiIssue.cancelled);
          }
          final end = (start + step).clamp(0, upload.length);
          outgoing.add(Uint8List.sublistView(upload, start, end));
          await outgoing.flush();
          progress?.call(end / upload.length);
        }
      } else if (body != null) {
        outgoing.headers.contentType = ContentType.json;
        outgoing.write(jsonEncode(body));
      } else if (form != null) {
        outgoing.headers.contentType = ContentType(
          'application',
          'x-www-form-urlencoded',
        );
        outgoing.write(form);
      }
      final response = await outgoing.close();
      final bytes = BytesBuilder(copy: false);
      await for (final chunk in response) {
        if (bytes.length + chunk.length > maxReplyBytes) {
          throw const ApiFailure(ApiIssue.invalidResponse);
        }
        bytes.add(chunk);
      }
      return ByteReply(
        response.statusCode,
        bytes.takeBytes(),
        retryAfter: response.headers.value('retry-after'),
        requestId: response.headers.value('x-request-id'),
        contentRange: response.headers.value('content-range'),
        etag: response.headers.value('etag'),
      );
    }

    try {
      return await operation().timeout(
        transferTimeout ?? timeout,
        onTimeout: () {
          timedOut = true;
          request?.abort();
          throw TimeoutException('Request timed out');
        },
      );
    } on Object {
      request?.abort();
      rethrow;
    } finally {
      cancel?._abort = null;
    }
  }

  @override
  void close() => _client.close(force: true);
}

class ApiClient {
  ApiClient(
    Uri origin, {
    ApiTransport? transport,
    this.tokenSource,
    this.timeout = const Duration(seconds: 6),
    this.retryDelay = const Duration(milliseconds: 250),
  }) : _origin = _checkOrigin(origin),
       _transport = transport ?? IoApiTransport(timeout);

  final Uri _origin;
  final ApiTransport _transport;
  final TokenSource? tokenSource;
  final Duration timeout;
  final Duration retryDelay;
  bool _closed = false;

  static Uri _checkOrigin(Uri value) {
    const loopback = {'localhost', '127.0.0.1', '::1', '10.0.2.2'};
    final local =
        kDebugMode && value.scheme == 'http' && loopback.contains(value.host);
    if ((!local && value.scheme != 'https') ||
        value.host.isEmpty ||
        value.userInfo.isNotEmpty ||
        value.hasQuery ||
        value.hasFragment ||
        (value.path.isNotEmpty && value.path != '/')) {
      throw ArgumentError('Invalid API origin');
    }
    return value;
  }

  Future<bool> readiness({ApiScope? scope}) async {
    final payload = await _get('/v1/ready', scope: scope);
    if (payload['status'] != 'ready') {
      throw const ApiFailure(ApiIssue.invalidResponse);
    }
    return true;
  }

  final _reads = <(Uri, String?), Future<Map<String, Object?>>>{};

  Future<Map<String, Object?>> read(
    String path, {
    Map<String, String>? query,
    ApiScope? scope,
    bool protected = false,
  }) => _get(path, query: query, scope: scope, protected: protected);

  /// Revalidate an active public view. No payload or validator is cached here.
  Future<({Map<String, Object?>? payload, PublicRevision? revision})>
  readPublicRevision(
    String path,
    ApiScope scope, {
    PublicRevision? current,
  }) async {
    if (!RegExp(r'^/v1/(content|objects)/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$')
        .hasMatch(path)) {
      throw ArgumentError('Public catalog detail path required');
    }
    final transport = _transport;
    if (transport is! PublicConditionalTransport) {
      return (payload: await _get(path, scope: scope), revision: null);
    }
    final uri = _uri(path, null);
    final match =
        current != null &&
        identical(current._owner, this) &&
        current._uri == uri &&
        identical(current._scope, scope) &&
        current._generation == scope._generation;
    final generation = ++scope._generation;
    void check() {
      if (_closed || scope._generation != generation) {
        throw const ApiFailure(ApiIssue.cancelled);
      }
    }

    check();
    final reply = await _fetchReply(
      () => transport.getPublic(uri, ifNoneMatch: match ? current._tag : null),
      check,
    );
    check();
    final tag = reply.etag;
    final next = tag != null && RegExp(r'^"[a-f0-9]{64}"$').hasMatch(tag)
        ? PublicRevision._(this, uri, scope, generation, tag)
        : null;
    if (reply.status == 304) {
      if (!match ||
          reply.body.isNotEmpty ||
          next == null ||
          tag != current._tag) {
        throw const ApiFailure(ApiIssue.invalidResponse);
      }
      return (payload: null, revision: next);
    }
    return (payload: _decode(reply), revision: next);
  }

  Future<Map<String, Object?>> write(
    String method,
    String path, {
    Map<String, Object?>? body,
    Uint8List? upload,
    String uploadMime = 'application/octet-stream',
    Map<String, String> headers = const {},
    TransferCancel? cancel,
    void Function(double)? onUploadProgress,
  }) async {
    final token = await _readToken();
    if (_closed) throw const ApiFailure(ApiIssue.cancelled);
    final transport = _transport;
    if (transport is! IoApiTransport) {
      throw StateError('Write transport required');
    }
    final reply = await transport.binary(
      _uri(path, null),
      method,
      token: token,
      body: body,
      upload: upload,
      uploadMime: uploadMime,
      headers: headers,
      cancel: cancel,
      progress: onUploadProgress,
    );
    if (_closed) throw const ApiFailure(ApiIssue.cancelled);
    return _decode(
      ApiReply(
        reply.status,
        utf8.decode(reply.body),
        retryAfter: reply.retryAfter,
        requestId: reply.requestId,
      ),
    );
  }

  Future<ByteReply> readRange(
    String path, {
    required int start,
    required int end,
    required int total,
    required String sha256,
    TransferCancel? cancel,
  }) async {
    if (start < 0 ||
        end < start ||
        end >= total ||
        end - start + 1 > 512 * 1024 ||
        !RegExp(r'^[0-9a-f]{64}$').hasMatch(sha256)) {
      throw ArgumentError('Invalid media range');
    }
    final transport = _transport;
    if (transport is! IoApiTransport) {
      throw StateError('Binary transport required');
    }
    final token = await _readToken();
    if (token == null) throw const ApiFailure(ApiIssue.signIn);
    if (_closed || cancel?.cancelled == true) {
      throw const ApiFailure(ApiIssue.cancelled);
    }
    final expectedTag = '"$sha256"';
    final reply = await transport.binary(
      _uri(path, null),
      'GET',
      token: token,
      headers: {'range': 'bytes=$start-$end', 'if-match': expectedTag},
      maxReplyBytes: end - start + 1 > 1024 ? end - start + 1 : 1024,
      cancel: cancel,
    );
    if (_closed || cancel?.cancelled == true || token != await _readToken()) {
      throw const ApiFailure(ApiIssue.cancelled);
    }
    if (reply.status != 206) {
      _decode(
        ApiReply(reply.status, utf8.decode(reply.body, allowMalformed: true)),
      );
      throw const ApiFailure(ApiIssue.invalidResponse);
    }
    if (reply.contentRange != 'bytes $start-$end/$total' ||
        reply.etag != expectedTag ||
        reply.body.length != end - start + 1) {
      throw const ApiFailure(ApiIssue.invalidResponse);
    }
    return reply;
  }

  Future<Uint8List> readBytes(
    String path, {
    required int maxBytes,
    TransferCancel? cancel,
  }) async {
    final transport = _transport;
    if (transport is! IoApiTransport) {
      throw StateError('Binary transport required');
    }
    if (maxBytes <= 0) throw ArgumentError.value(maxBytes);
    final token = await _readToken();
    if (_closed || cancel?.cancelled == true) {
      throw const ApiFailure(ApiIssue.cancelled);
    }
    if (token == null) throw const ApiFailure(ApiIssue.signIn);
    final reply = await transport.binary(
      _uri(path, null),
      'GET',
      token: token,
      headers: const {'accept': 'image/*, application/octet-stream'},
      maxReplyBytes: maxBytes,
      cancel: cancel,
    );
    if (_closed || cancel?.cancelled == true || token != await _readToken()) {
      throw const ApiFailure(ApiIssue.cancelled);
    }
    if (reply.status != 200) {
      _decode(
        ApiReply(
          reply.status,
          utf8.decode(reply.body, allowMalformed: true),
          retryAfter: reply.retryAfter,
          requestId: reply.requestId,
        ),
      );
      throw const ApiFailure(ApiIssue.invalidResponse);
    }
    return reply.body;
  }

  Uri _uri(String path, Map<String, String>? query) {
    if (!path.startsWith('/') ||
        path.startsWith('//') ||
        path.contains('?') ||
        path.contains('#')) {
      throw ArgumentError(
        'Use a service-relative path without query or fragment',
      );
    }
    return _origin.replace(path: path, queryParameters: query);
  }

  Future<Map<String, Object?>> _get(
    String path, {
    Map<String, String>? query,
    ApiScope? scope,
    bool protected = false,
  }) async {
    final generation = scope == null ? null : ++scope._generation;
    void checkActive() {
      if (_closed || scope?._generation != generation) {
        throw const ApiFailure(ApiIssue.cancelled);
      }
    }

    checkActive();
    final token = protected ? await _readToken() : null;
    checkActive();
    if (protected && token == null) throw const ApiFailure(ApiIssue.signIn);

    final key = (_uri(path, query), token);
    final request = _reads.putIfAbsent(key, () async {
      try {
        return await _fetch(key.$1, token);
      } finally {
        _reads.remove(key);
      }
    });
    try {
      final value = await request;
      if (protected && token != await _readToken()) {
        throw const ApiFailure(ApiIssue.cancelled);
      }
      checkActive();
      return {...value};
    } on Object {
      checkActive();
      rethrow;
    }
  }

  Future<Map<String, Object?>> _fetch(Uri uri, String? token) async {
    void checkActive() {
      if (_closed) throw const ApiFailure(ApiIssue.cancelled);
    }

    return _decode(
      await _fetchReply(() => _transport.get(uri, token: token), checkActive),
    );
  }

  Future<ApiReply> _fetchReply(
    Future<ApiReply> Function() request,
    void Function() checkActive,
  ) async {
    for (var attempt = 0; attempt < 2; attempt++) {
      checkActive();
      try {
        final reply = await request().timeout(timeout);
        checkActive();
        if (attempt == 0 && (reply.status == 502 || reply.status == 504)) {
          await Future<void>.delayed(retryDelay);
          continue;
        }
        return reply;
      } on IOException {
        checkActive();
        if (attempt != 0) throw const ApiFailure(ApiIssue.network);
      } on TimeoutException {
        checkActive();
        if (attempt != 0) throw const ApiFailure(ApiIssue.network);
      }
      await Future<void>.delayed(retryDelay);
    }
    throw const ApiFailure(ApiIssue.network);
  }

  Future<String?> _readToken() async {
    try {
      final token = await tokenSource?.call().timeout(timeout);
      if (token != null &&
          RegExp(r'^[A-Za-z0-9._~-]{1,2048}$').hasMatch(token)) {
        return token;
      }
      return null;
    } on Exception {
      return null;
    }
  }

  Map<String, Object?> _decode(ApiReply reply) {
    Map<String, Object?>? json;
    try {
      final body = jsonDecode(reply.body);
      if (body is Map<String, Object?>) json = body;
    } on FormatException {
      // Proxies can replace JSON with an HTML error page.
    }
    if (reply.status >= 200 && reply.status < 300 && json != null) return json;

    final error = json?['error'];
    final code = error is Map<String, Object?> ? error['code'] : null;
    final issue = switch ((reply.status, code)) {
      (401, _) => ApiIssue.signIn,
      (403, _) => ApiIssue.forbidden,
      (404, _) => ApiIssue.notFound,
      (410, _) => ApiIssue.gone,
      (429, _) => ApiIssue.rateLimited,
      (503, 'maintenance') => ApiIssue.maintenance,
      (
        503,
        'cost_limited' ||
            'budget_unknown' ||
            'budget_exhausted' ||
            'storage_limited',
      ) =>
        ApiIssue.budget,
      (502 || 503 || 504, _) => ApiIssue.unavailable,
      _ => ApiIssue.invalidResponse,
    };
    final seconds = int.tryParse(reply.retryAfter ?? '');
    final id = reply.requestId;
    final markerId = json?['id'], revision = json?['revision'];
    final markerValid =
        reply.status == 410 &&
        json?['fixture'] == true &&
        const {'withdrawn', 'restricted', 'stale'}.contains(json?['state']) &&
        markerId is String &&
        RegExp(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$').hasMatch(markerId) &&
        revision is int &&
        revision >= 1 &&
        revision <= 1000000;
    throw ApiFailure(
      issue,
      reason: code is String && RegExp(r'^[a-z_]{1,48}$').hasMatch(code)
          ? code
          : null,
      marker: markerValid ? json!['state'] as String : null,
      markerItem: markerValid ? markerId : null,
      markerRevision: markerValid ? revision : null,
      retryAfter: seconds != null && seconds > 0 && seconds <= 86400
          ? Duration(seconds: seconds)
          : null,
      requestId: id != null && RegExp(r'^[a-f0-9-]{36}$').hasMatch(id)
          ? id
          : null,
    );
  }

  void close() {
    _closed = true;
    _transport.close();
  }
}
