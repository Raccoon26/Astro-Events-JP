import 'dart:convert';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/data.dart';
import 'package:hoshizora_hiroba/features/network.dart';
import 'package:hoshizora_hiroba/models.dart';
import 'package:hoshizora_hiroba/store.dart';

final fixtureData = decode(File('assets/catalog.json').readAsStringSync());
final date = instant(fixtureData['clock']);
final rows = entries(fixtureData['content'], 40).map(json).toList();
final details = json(fixtureData['details']);
final _host = Uri.https('fixture.example.org');

class Switchable implements ApiTransport {
  final FixtureTransport fixture = FixtureTransport(
    load: () async => fixtureData,
  );
  bool offline = false, withdraw = false;
  int calls = 0;
  @override
  Future<ApiReply> get(Uri u, {String? token}) async {
    calls++;
    if (offline) throw const SocketException('isolated offline');
    if (withdraw && u.path == '/v1/content/sample-news') {
      return const ApiReply(
        410,
        '{"fixture":true,"state":"withdrawn","id":"sample-news","revision":2}',
      );
    }
    return fixture.get(u, token: token);
  }

  @override
  void close() => fixture.close();
}

CatalogRepository connect(
  FoundationDatabase db, {
  ApiTransport? transport,
  bool offline = false,
  DateTime Function()? clock,
}) {
  final r = CatalogRepository(
    client: ApiClient(
      _host,
      transport: transport ?? FixtureTransport(load: () async => fixtureData),
      retryDelay: Duration.zero,
    ),
    db: db,
    now: clock ?? (() => date),
    allowSyntheticOffline: offline,
  );
  addTearDown(r.close);
  return r;
}

void main() {
  for (final kind in ContentKind.values) {
    test('R04 JSON round-trips ${kind.wire}', () {
      final item = CatalogEntry.from(
        rows.firstWhere((v) => v['kind'] == kind.wire),
      );
      final document = CatalogDetail.from(json(details[item.key]));
      expect(document.entry.kind, kind);
      expect(document.entry.key, item.key);
      expect(document.current(date), isTrue);
      expect(document.citations.values.single, contains('合成観測室'));
    });
  }
  test('JST changes the date without inventing time for date-only values', () {
    expect(
      jst(DateTime.parse('2026-12-05T17:00:00.000Z')),
      '2026年12月6日 02:00 JST',
    );
    final sample = entries(
      fixtureData['events'],
      60,
    ).map(json).firstWhere((x) => x['datePrecision'] == 'date');
    final event = EventEntry.from(sample);
    expect(event.start, isNull);
    expect(event.date, '2026-12-20');
  });
  test('full-width catalog input and leading zeroes are normalized', () {
    expect(normalize('Ｍｅｓｓｉｅｒ　００３１'), 'm31');
    expect(normalize('ＮＧＣ 224'), 'ngc224');
    expect(normalize('ＩＣ０１００'), 'ic100');
  });
  test('strict projection rejects malformed and credential-bearing fields', () {
    expect(() => url('http://fixture.example.org/a'), throwsFormatException);
    expect(
      () => url('https://fixture.example.org/a?api_key=not-a-secret'),
      throwsFormatException,
    );
    expect(() => url('https://10.0.0.1/a'), throwsFormatException);
    expect(
      () => CatalogEntry.from({...rows.first, 'verified': false}),
      throwsFormatException,
    );
    expect(
      () => CatalogDetail.from({
        ...json(details['sample-news']),
        'fixture': false,
      }),
      throwsFormatException,
    );
    expect(() => instant('2026-02-31T00:00:00.000Z'), throwsFormatException);
  });
  test('official photo only discloses the permitted link projection', () {
    final photo = CatalogDetail.from(json(details['sample-nebula']))
        .media
        .single;
    expect(photo.thumbnail.$1, MediaState.link);
    expect(photo.original.$1, MediaState.link);
    expect(photo.thumbnail.$2, contains('fixture.example.org'));
    expect(photo.thumbnail.$3.single, contains('合成'));
  });
  test('unknown timing and cost never become synthetic public facts', () {
    final event = EventEntry.from(
      entries(
        fixtureData['events'],
        60,
      ).map(json).firstWhere((e) => e['stableEventId'] == 'demo-vtuber'),
    );
    expect(event.category, 'vtuber');
    expect(event.fee, isNull);
    expect(event.deadline, isNull);
  });
  test('corrected content and tombstone payloads match the isolated TypeScript marker', () {
    expect(CatalogDetail.from(json(details['sample-news'])).correction, isTrue);
    expect(CatalogDetail.from(json(details['sample-news'])).entry.revision, 2);
    expect(json(details['sample-withdrawn'])['state'], 'withdrawn');
    expect(json(details['sample-stale'])['state'], 'stale');
    expect(
      () => CatalogDetail.from(json(details['sample-withdrawn'])),
      throwsFormatException,
    );
  });
  test('catalog and event paging preserve distinct identities and two exact alias candidates', () async {
    final db = FoundationDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    final repo = connect(db);
    final first = (await repo.feed()).page,
        second = (await repo.feed(cursor: first.next)).page;
    expect(first.items, hasLength(8));
    expect(
      first.items
          .map((e) => e.key)
          .toSet()
          .intersection(second.items.map((e) => e.key).toSet()),
      isEmpty,
    );
    expect((await repo.feed(query: 'アンドロメダ')).page.items, hasLength(2));
    expect(
      (await repo.feed(query: 'Ｍ ３１')).page.items.single.key,
      'sample-andromeda',
    );
    expect(
      (await repo.feed(relatedTo: 'sample-andromeda')).page.items
          .map((i) => i.kind),
      containsAll([ContentKind.news, ContentKind.research, ContentKind.photo]),
    );
    expect(
      await repo.events(prefecture: 47).then((x) => x.items.single.key),
      'demo-outreach',
    );
    expect(
      await repo.events(category: 'vtuber').then((x) => x.items.single.key),
      'demo-vtuber',
    );
    expect(
      await repo
          .events(facility: 'planetarium', date: '2026-12-13')
          .then((x) => x.items.single.key),
      'demo-dome',
    );
  });
  test('Foundation coalesces simultaneous duplicate read requests', () async {
    final store = FoundationDatabase(NativeDatabase.memory());
    addTearDown(store.close);
    final mock = Switchable(), r = connect(store, transport: mock);
    await Future.wait([r.feed(), r.feed(), r.feed()]);
    expect(mock.calls, 1);
  });
  test('offline summaries survive reopen and suppress photographs, volatile numbers and known withdrawn content', () async {
    final db = FoundationDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    final mock = Switchable();
    var now = date;
    final first = connect(db, transport: mock, offline: true, clock: () => now);
    await first.feed();
    mock.withdraw = true;
    await expectLater(
      first.detail('sample-news'),
      throwsA(isA<ApiFailure>().having((e) => e.marker, 'marker', 'withdrawn')),
    );
    final transport = Switchable()..offline = true;
    final second = connect(
      db,
      transport: transport,
      offline: true,
      clock: () => now,
    );
    now = now.add(const Duration(minutes: 2));
    final fallback = await second.feed();
    expect(fallback.offlineAt, date);
    expect(fallback.page.items, isNotEmpty);
    expect(
      fallback.page.items.map((x) => x.key),
      isNot(contains('sample-news')),
    );
    expect(
      fallback.page.items.map((x) => x.kind),
      isNot(contains(ContentKind.photo)),
    );
    expect(
      fallback.page.items.map((x) => x.kind),
      isNot(contains(ContentKind.weather)),
    );
    await expectLater(
      second.detail('sample-paper'),
      throwsA(isA<ApiFailure>()),
    );
    now = now.add(const Duration(minutes: 9));
    await expectLater(second.feed(), throwsA(isA<ApiFailure>()));
    now = date.subtract(const Duration(seconds: 1));
    await expectLater(second.feed(), throwsA(isA<ApiFailure>()));
  });
  test(
    'no offline permission means no stored copy of the no-store service',
    () async {
      final db = FoundationDatabase(NativeDatabase.memory());
      addTearDown(db.close);
      final mock = Switchable(), r = connect(db, transport: mock);
      await r.feed();
      mock.offline = true;
      await expectLater(r.feed(), throwsA(isA<ApiFailure>()));
    },
  );
  test(
    'Foundation HTTP client reads the same R04 JSON through a loopback mock',
    () async {
      final db = FoundationDatabase(NativeDatabase.memory());
      addTearDown(db.close);
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));
      var count = 0;
      server.listen((request) async {
        count++;
        expect(request.method, 'GET');
        expect(request.headers.value('authorization'), isNull);
        request.response.headers.set('cache-control', 'no-store, private');
        final item = details[request.uri.pathSegments.last];
        request.response.statusCode =
            request.uri.path.endsWith('sample-withdrawn') ? 410 : 200;
        request.response.write(jsonEncode(item));
        await request.response.close();
      });
      final repo = CatalogRepository(
        client: ApiClient(Uri.http('127.0.0.1:${server.port}')),
        db: db,
        now: () => date,
      );
      addTearDown(repo.close);
      expect((await repo.detail('sample-paper')).fields['査読'], 'プレプリント');
      await expectLater(
        repo.detail('sample-withdrawn'),
        throwsA(
          isA<ApiFailure>().having((e) => e.marker, 'marker', 'withdrawn'),
        ),
      );
      expect(count, 2);
      expect(await db.read('r05-public-preview', 'home'), isNull);
    },
  );
}
