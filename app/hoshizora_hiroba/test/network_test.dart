// ignore_for_file: avoid_relative_lib_imports

import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import '../lib/features/network.dart';

class FakeTransport implements ApiTransport {
  var count = 0;
  final pending = Completer<ApiReply>();
  @override
  Future<ApiReply> get(Uri uri, {String? token}) {
    count++;
    return pending.future;
  }

  @override
  void close() {}
}

void main() {
  test(
    'visible revalidation sends only the current scoped public validator',
    () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));
      final firstTag = '"${'a' * 64}"';
      final newTag = '"${'b' * 64}"';
      final seen = <String?>[];
      var revision = 1;
      var withdrawn = false;
      var spuriouslyNotModified = false;
      server.listen((request) async {
        final incoming = request.headers.value(HttpHeaders.ifNoneMatchHeader);
        seen.add(incoming);
        final tag = revision == 1 ? firstTag : newTag;
        request.response.headers.set('cache-control', 'private, no-store');
        if (withdrawn) {
          request.response.statusCode = 410;
          request.response.write(
            '{"state":"withdrawn","id":"item","revision":3}',
          );
        } else {
          request.response.headers.set('etag', tag);
          if (spuriouslyNotModified || incoming == tag) {
            request.response.statusCode = 304;
          } else {
            request.response.write('{"revision":$revision}');
          }
        }
        await request.response.close();
      });
      final api = ApiClient(Uri.http('127.0.0.1:${server.port}'));
      addTearDown(api.close);
      final scope = ApiScope();
      const path = '/v1/content/item';
      final first = await api.readPublicRevision(path, scope);
      expect(first.payload, {'revision': 1});
      final unchanged = await api.readPublicRevision(
        path,
        scope,
        current: first.revision,
      );
      expect(unchanged.payload, isNull);
      revision = 2;
      final changed = await api.readPublicRevision(
        path,
        scope,
        current: unchanged.revision,
      );
      expect(changed.payload, {'revision': 2});
      withdrawn = true;
      await expectLater(
        api.readPublicRevision(path, scope, current: changed.revision),
        throwsA(
          isA<ApiFailure>().having((e) => e.issue, 'issue', ApiIssue.gone),
        ),
      );
      withdrawn = false;
      spuriouslyNotModified = true;
      await expectLater(
        api.readPublicRevision(path, ApiScope(), current: changed.revision),
        throwsA(
          isA<ApiFailure>().having(
            (e) => e.issue,
            'issue',
            ApiIssue.invalidResponse,
          ),
        ),
      );
      expect(seen, [null, firstTag, firstTag, newTag, null]);
      await expectLater(
        api.readPublicRevision('/v1/me', scope),
        throwsArgumentError,
      );
    },
  );
  test(
    'coalesce only identical authorized GETs while keeping cancellation scoped',
    () async {
      final transport = FakeTransport();
      final client = ApiClient(
        Uri.https('api.invalid'),
        transport: transport,
        tokenSource: () async => 'session',
      );
      addTearDown(client.close);
      final scope = ApiScope();
      final stale = client.read('/v1/posts', protected: true, scope: scope);
      final active = client.read('/v1/posts', protected: true);
      await Future<void>.delayed(Duration.zero);
      expect(transport.count, 1);
      scope.invalidate();
      final cancelled = expectLater(
        stale,
        throwsA(
          isA<ApiFailure>().having((e) => e.issue, 'issue', ApiIssue.cancelled),
        ),
      );
      transport.pending.complete(const ApiReply(200, '{"items":[]}'));
      expect(await active, {'items': []});
      await cancelled;
    },
  );
  test(
    'protected read discards a response after the active account changes',
    () async {
      final transport = FakeTransport();
      var current = 'first';
      final client = ApiClient(
        Uri.https('api.invalid'),
        transport: transport,
        tokenSource: () async => current,
      );
      addTearDown(client.close);
      final future = client.read('/v1/posts', protected: true);
      await Future<void>.delayed(Duration.zero);
      current = 'second';
      transport.pending.complete(const ApiReply(200, '{"items":[1]}'));
      await expectLater(
        future,
        throwsA(
          isA<ApiFailure>().having((e) => e.issue, 'issue', ApiIssue.cancelled),
        ),
      );
    },
  );

  test('local cleartext never accepts an off-device destination and relative paths do not replace the origin', () async {
    expect(() => ApiClient(Uri.http('outside.invalid')), throwsArgumentError);
    final client = ApiClient(
      Uri.https('api.invalid'),
      transport: FakeTransport(),
    );
    addTearDown(client.close);
    await expectLater(
      client.read('//outside.invalid/private'),
      throwsArgumentError,
    );
  });
}
