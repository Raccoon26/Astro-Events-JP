// ignore_for_file: avoid_relative_lib_imports

import 'dart:async';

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
