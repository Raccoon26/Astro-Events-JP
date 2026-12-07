import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app.dart';
import 'features/network.dart';
import 'models.dart';
import 'placements.dart';
import 'store.dart';

typedef Clock = DateTime Function();
typedef VisibleDetail = ({CatalogDetail detail, PublicRevision? revision});
typedef DetailView = ({ApiScope scope, VisibleDetail content});

final repositoryProvider = Provider<CatalogRepository>((ref) {
  final repo = CatalogRepository(
    client: ApiClient(
      r08CatalogPreview ? r08LocalOrigin() : Uri.https('fixture.example.org'),
      transport: r08CatalogPreview
          ? _LiveCatalogTransport()
          : FixtureTransport(),
    ),
    db: ref.watch(databaseProvider),
    now: () => DateTime.parse('2026-12-06T12:00:00.000Z'),
    allowSyntheticOffline: !r08CatalogPreview,
  );
  ref.onDispose(repo.close);
  return repo;
});

class _LiveCatalogTransport implements PublicConditionalTransport {
  final _catalog = r08LocalTransport();
  final _events = FixtureTransport();

  @override
  Future<ApiReply> get(Uri uri, {String? token}) {
    if (uri.path == '/v1/events' || uri.path.startsWith('/v1/events/')) {
      return _events.get(uri);
    }
    return _catalog.get(uri);
  }

  @override
  Future<ApiReply> getPublic(Uri uri, {String? ifNoneMatch}) =>
      _catalog.getPublic(uri, ifNoneMatch: ifNoneMatch);

  @override
  void close() {
    _catalog.close();
    _events.close();
  }
}

const prefectures = [
  '北海道',
  '青森県',
  '岩手県',
  '宮城県',
  '秋田県',
  '山形県',
  '福島県',
  '茨城県',
  '栃木県',
  '群馬県',
  '埼玉県',
  '千葉県',
  '東京都',
  '神奈川県',
  '新潟県',
  '富山県',
  '石川県',
  '福井県',
  '山梨県',
  '長野県',
  '岐阜県',
  '静岡県',
  '愛知県',
  '三重県',
  '滋賀県',
  '京都府',
  '大阪府',
  '兵庫県',
  '奈良県',
  '和歌山県',
  '鳥取県',
  '島根県',
  '岡山県',
  '広島県',
  '山口県',
  '徳島県',
  '香川県',
  '愛媛県',
  '高知県',
  '福岡県',
  '佐賀県',
  '長崎県',
  '熊本県',
  '大分県',
  '宮崎県',
  '鹿児島県',
  '沖縄県',
];
const eventCategories = {
  'astronomy': '観望・天文',
  'space-development': '宇宙開発',
  'research': '研究・講演',
  'local': '地域イベント',
  'facility': '施設イベント',
  'vtuber': 'VTuber・科学',
};
const facilityLabels = {
  'observatory': '天文台',
  'science-museum': '科学館',
  'museum': '博物館',
  'planetarium': 'プラネタリウム',
  'online': 'オンライン',
};

String normalize(String value) {
  final compact = String.fromCharCodes(
    value.runes.map(
      (r) => r >= 0xff01 && r <= 0xff5e
          ? r - 0xfee0
          : r == 0x3000
          ? 32
          : r,
    ),
  ).toLowerCase().trim().replaceAll(RegExp(r'\s+'), ' ');
  final catalog = RegExp(r'^(m|messier|ngc|ic)\s*0*(\d+)([a-z]?)$')
      .firstMatch(compact);
  return catalog == null
      ? compact
      : '${catalog[1] == 'messier' ? 'm' : catalog[1]}${catalog[2]}${catalog[3]}';
}

class FixtureTransport implements ApiTransport {
  FixtureTransport({Future<Json> Function()? load}) : _load = load ?? _asset;
  final Future<Json> Function() _load;
  Future<Json>? _payload;
  static Future<Json> _asset() async =>
      decode(await rootBundle.loadString('assets/catalog.json'));
  @override
  Future<ApiReply> get(Uri uri, {String? token}) async {
    if (uri.origin != 'https://fixture.example.org' || token != null) {
      return const ApiReply(403, '{}');
    }
    final payload = await (_payload ??= _load());
    fixture(payload);
    final list = uri.pathSegments;
    final params = uri.queryParameters;
    if (list.length >= 3 && list[0] == 'v1') {
      final key = list[2];
      if (list[1] == 'events' && list.length == 3) {
        final matches = entries(
          payload['events'],
          60,
        ).map(json).where((e) => e['stableEventId'] == key);
        return matches.isEmpty
            ? const ApiReply(404, '{}')
            : _reply(200, {...matches.first, 'fixture': true});
      }
      if ((list[1] == 'content' || list[1] == 'objects') && list.length == 3) {
        final result = json(payload['details'])[key];
        if (result == null) return const ApiReply(404, '{}');
        final item = json(result);
        if (list[1] == 'objects' && item['kind'] != 'celestial-object') {
          return const ApiReply(404, '{}');
        }
        return _reply(item['state'] == null ? 200 : 410, item);
      }
      if (list[1] == 'objects' && list.length == 4 && list[3] == 'related') {
        if (key != 'sample-andromeda') {
          return _reply(200, {'fixture': true, 'items': [], 'next': null});
        }
        return _page(
          entries(json(payload['related'])['items'], 12).map(json),
          params,
        );
      }
    }
    if (uri.path == '/v1/events') {
      final items = entries(payload['events'], 60).map(json).where((item) {
        final e = EventEntry.from(item);
        final q = normalize(params['q'] ?? '');
        return (params['prefecture'] == null ||
                '${e.prefecture}' == params['prefecture']) &&
            (params['category'] == null || e.category == params['category']) &&
            (params['facility'] == null || e.facility == params['facility']) &&
            (params['date'] == null || e.date == params['date']) &&
            (q.isEmpty ||
                normalize('${e.title} ${e.city ?? ''} ${e.venue ?? ''}')
                    .contains(q));
      });
      return _page(items, params);
    }
    if (!['/v1/content', '/v1/search', '/v1/objects'].contains(uri.path)) {
      return const ApiReply(404, '{}');
    }
    final items =
        entries(payload['content'], 60).map(json).where((item) {
          final e = CatalogEntry.from(item);
          final kinds = params['kind']?.split(',');
          if (uri.path == '/v1/objects' && e.kind != ContentKind.object ||
              kinds != null && !kinds.contains(e.kind.wire)) {
            return false;
          }
          if (uri.path != '/v1/search') return true;
          final q = normalize(params['q'] ?? '');
          final d = json(json(payload['details'])[e.key]);
          final include = [
            e.title,
            ...e.title.split(' '),
            ...e.aliases,
            ...e.identifiers,
            ...entries(d['tags'] ?? [], 16).map(text),
          ];
          return include.any((candidate) => normalize(candidate) == q);
        }).toList()..sort((a, b) {
          final byTime = instant(b['publishedAt'])
              .compareTo(instant(a['publishedAt']));
          return byTime != 0 ? byTime : id(a['id']).compareTo(id(b['id']));
        });
    return _page(items, params);
  }

  ApiReply _page(Iterable<Json> items, Map<String, String> params) {
    final list = items.toList(),
        limit = (int.tryParse(params['limit'] ?? '') ?? 8).clamp(1, 12);
    final start = int.tryParse(params['cursor'] ?? '0');
    if (start == null || start < 0 || start > 60) {
      return const ApiReply(400, '{}');
    }
    final end = start + limit;
    return _reply(200, {
      'fixture': true,
      'items': list.skip(start).take(limit).toList(),
      'next': end < list.length ? '$end' : null,
    });
  }

  ApiReply _reply(int code, Json value) => ApiReply(code, jsonEncode(value));
  @override
  void close() {}
}

class Feed {
  const Feed(this.page, {this.offlineAt});
  final ReadPage<CatalogEntry> page;
  final DateTime? offlineAt;
}

class ReadHeld implements Exception {
  const ReadHeld(this.reason);
  final String reason;
}

const _owner = 'r05-public-preview';
const _fresh = Duration(minutes: 10);

class CatalogRepository {
  CatalogRepository({
    required this.client,
    required this.db,
    required this.now,
    this.allowSyntheticOffline = false,
  });
  final ApiClient client;
  final FoundationDatabase db;
  final Clock now;
  final bool allowSyntheticOffline;
  final _fence = <String, int>{};
  var _cacheUnsafe = false;
  bool _fenceLoaded = false;
  Future<void>? _loadingFence;
  Future<void> _ensureFence() async {
    if (_fenceLoaded) return;
    await (_loadingFence ??= _loadFence());
  }

  Future<void> _loadFence() async {
    try {
      final raw = await db.read(_owner, 'fence');
      if (raw != null) {
        if (raw.length > 8192) throw const FormatException('large fence');
        final j = decode(raw);
        if (j.length > 64 || j['blocked'] == true) {
          _cacheUnsafe = true;
        } else {
          for (final entry in j.entries) {
            _fence[id(entry.key)] = entry.value == 1000001
                ? 1000001
                : rev(entry.value);
          }
        }
      }
    } on Object {
      _cacheUnsafe = true;
    } finally {
      _fenceLoaded = true;
    }
  }

  Future<void> _pin(String key, int version) async {
    if (!allowSyntheticOffline) return;
    await _ensureFence();
    final previous = _fence[key] ?? 0;
    if (previous >= version) return;
    _fence[key] = version;
    try {
      _cacheUnsafe = _cacheUnsafe || _fence.length > 64;
      await db.save(
        _owner,
        'fence',
        jsonEncode(_cacheUnsafe ? {'blocked': true} : _fence),
      );
    } on Object {
      _cacheUnsafe = true;
    }
  }

  Future<Feed> feed({
    ContentKind? kind,
    String? query,
    String? cursor,
    String? relatedTo,
  }) async {
    final main =
        kind == null && query == null && cursor == null && relatedTo == null;
    try {
      final result = await client.read(
        relatedTo != null
            ? '/v1/objects/${id(relatedTo)}/related'
            : query != null
            ? '/v1/search'
            : kind == ContentKind.object
            ? '/v1/objects'
            : '/v1/content',
        query: {
          'limit': '8',
          if (kind != null) 'kind': kind.wire,
          if (query != null) 'q': _query(query),
          if (query != null) 'scope': 'information',
          'cursor': ?cursor,
        },
      );
      final parsed = ReadPage.parse(result, CatalogEntry.from);
      final visible = parsed.items.where((e) => e.current(now())).toList();
      if (allowSyntheticOffline) {
        await _ensureFence();
        for (final row in visible) {
          await _pin(row.key, row.revision);
        }
        visible.removeWhere((row) => (_fence[row.key] ?? 0) > row.revision);
        if (main) await _saveFeed(visible);
      }
      return Feed(ReadPage(visible, parsed.next));
    } on ApiFailure catch (e) {
      if (main && allowSyntheticOffline && e.issue == ApiIssue.network) {
        final saved = await _offline();
        if (saved != null) return saved;
      }
      rethrow;
    }
  }

  Future<CatalogDetail> detail(String key, {bool object = false}) async =>
      (await visibleDetail(key, ApiScope(), object: object)).detail;

  /// The caller may pass the currently displayed detail for this scope only.
  Future<VisibleDetail> visibleDetail(
    String key,
    ApiScope scope, {
    bool object = false,
    VisibleDetail? current,
  }) async {
    final route = object ? '/v1/objects/${id(key)}' : '/v1/content/${id(key)}';
    try {
      final response = await client.readPublicRevision(
        route,
        scope,
        current: current?.revision,
      );
      final payload = response.payload;
      final data = payload != null
          ? CatalogDetail.from(payload)
          : current?.detail ??
                (throw const FormatException('missing current view'));
      if (data.entry.key != key ||
          (object && data.entry.kind != ContentKind.object)) {
        throw const FormatException('identity');
      }
      if (!data.current(now())) {
        await _pin(key, data.entry.revision + 1);
        throw const ReadHeld('公開状況を更新しています');
      }
      if (allowSyntheticOffline) {
        await _ensureFence();
        if ((_fence[key] ?? 0) > data.entry.revision) {
          throw const ReadHeld('公開情報を再確認してください');
        }
        await _pin(key, data.entry.revision);
      }
      return (detail: data, revision: response.revision);
    } on ApiFailure catch (e) {
      if (allowSyntheticOffline &&
          (e.issue == ApiIssue.gone || e.issue == ApiIssue.notFound)) {
        await _ensureFence();
        final known = _fence[key] ?? 0;
        final version = e.markerItem == key ? e.markerRevision ?? known : known;
        if (e.markerItem == key && e.marker == 'withdrawn') {
          await _pin(key, 1000001);
        } else if (known > 0 || version > 0) {
          await _pin(key, (known > version ? known : version) + 1);
        }
      }
      rethrow;
    }
  }

  Future<ReadPage<EventEntry>> events({
    int? prefecture,
    String? category,
    String? facility,
    String? date,
    String? query,
    String? cursor,
  }) async {
    final data = await client.read(
      '/v1/events',
      query: {
        'limit': '8',
        if (prefecture != null) 'prefecture': '$prefecture',
        'category': ?category,
        'facility': ?facility,
        if (date != null) 'date': day(date),
        if (query != null) 'q': _query(query),
        'cursor': ?cursor,
      },
    );
    final parsed = ReadPage.parse(data, EventEntry.from);
    return ReadPage(
      parsed.items.where((e) => e.current(now())).toList(),
      parsed.next,
    );
  }

  Future<EventEntry> event(String key) async {
    final data = await client.read('/v1/events/${id(key)}');
    fixture(data);
    final item = EventEntry.from(data);
    if (key != item.key || !item.current(now())) {
      throw const ReadHeld('開催情報を再確認しています');
    }
    return item;
  }

  String _query(String value) => text(value.trim(), 160);
  Future<void> _saveFeed(List<CatalogEntry> values) async {
    if (_cacheUnsafe) return;
    final checked = now().toUtc();
    final safe = [
      for (final e in values)
        if (e.kind != ContentKind.photo &&
            e.kind != ContentKind.weather &&
            e.current(checked))
          {
            'id': e.key,
            'kind': e.kind.wire,
            'titleJa': e.title,
            'summaryJa': e.summary,
            'revision': e.revision,
            'publishedAt': e.published.toIso8601String(),
            'validUntil': e.until.toIso8601String(),
            'verified': true,
          },
    ];
    try {
      await db.save(
        _owner,
        'home',
        jsonEncode({'checked': checked.toIso8601String(), 'items': safe}),
      );
    } on Object {
      _cacheUnsafe = true;
    }
  }

  Future<Feed?> _offline() async {
    await _ensureFence();
    if (_cacheUnsafe) return null;
    try {
      final row = await db.read(_owner, 'home');
      if (row == null || row.length > 30_000) return null;
      final j = decode(row),
          checked = instant(decode(row)['checked']),
          at = now().toUtc();
      if (at.isBefore(checked) || !at.isBefore(checked.add(_fresh))) {
        return null;
      }
      final values = entries(j['items'], 8)
          .map((v) => CatalogEntry.from(json(v)))
          .where(
            (e) =>
                e.current(at) &&
                e.kind != ContentKind.photo &&
                e.kind != ContentKind.weather &&
                _fence[e.key] == e.revision,
          )
          .toList();
      return values.isEmpty
          ? null
          : Feed(ReadPage(values, null), offlineAt: checked);
    } on Object {
      return null;
    }
  }

  void close() => client.close();
}

final detailProvider = FutureProvider.autoDispose
    .family<DetailView, (String, bool)>((ref, key) async {
      final scope = ApiScope();
      ref.onDispose(scope.invalidate);
      final content = await ref
          .watch(repositoryProvider)
          .visibleDetail(key.$1, scope, object: key.$2);
      return (scope: scope, content: content);
    });
final eventProvider = FutureProvider.autoDispose.family<EventEntry, String>(
  (ref, key) => ref.watch(repositoryProvider).event(key),
);
