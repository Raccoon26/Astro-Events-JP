import 'dart:convert';

typedef Json = Map<String, Object?>;

enum ContentKind {
  news('news', 'ニュース'),
  research('research', '研究・論文'),
  photo('official-photo', '公式天体写真'),
  object('celestial-object', '天体図鑑'),
  fact('fact', '天文知識'),
  history('history', '天文・宇宙の歴史'),
  mission('mission', '宇宙開発'),
  phenomenon('phenomenon', '天文現象'),
  weather('space-weather', '宇宙天気'),
  guide('observing-guide', '観測ガイド'),
  seasonal('seasonal-target', '季節の星空'),
  equipment('equipment', '観測機材');

  const ContentKind(this.wire, this.label);
  final String wire, label;
  String get route => switch (this) {
    photo => 'photos',
    object => 'objects',
    mission => 'missions',
    phenomenon => 'phenomena',
    fact => 'knowledge',
    guide => 'observing',
    seasonal => 'seasonal',
    _ => wire,
  };
  static ContentKind fromRoute(Object? value) => values.firstWhere(
    (k) => k.route == value || k.wire == value,
    orElse: () => throw const FormatException('route'),
  );
  static ContentKind parse(Object? value) => values.firstWhere(
    (k) => k.wire == value,
    orElse: () => throw const FormatException('kind'),
  );
}

Json json(Object? v) => v is Json ? v : throw const FormatException('object');
Json decode(String value) => json(jsonDecode(value));
String text(Object? v, [int max = 1800]) {
  if (v is! String ||
      v.isEmpty ||
      v.length > max ||
      RegExp(r'[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]')
          .hasMatch(v)) {
    throw const FormatException('text');
  }
  return v;
}

String? optional(Object? v, [int max = 1800]) =>
    v == null ? null : text(v, max);
List<Object?> entries(Object? v, [int max = 24]) =>
    v is List<Object?> && v.length <= max
    ? v
    : throw const FormatException('list');
String id(Object? v) {
  final value = text(v, 80);
  if (!RegExp(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$').hasMatch(value)) {
    throw const FormatException('id');
  }
  return value;
}

int rev(Object? v) => v is int && v > 0 && v <= 1000000
    ? v
    : throw const FormatException('revision');
DateTime instant(Object? v) {
  final s = text(v, 24), d = DateTime.tryParse(text(v, 24));
  if (d == null || !d.isUtc || d.toIso8601String() != s) {
    throw const FormatException('instant');
  }
  return d;
}

String day(Object? v) {
  final s = text(v, 10);
  instant('${s}T00:00:00.000Z');
  return s;
}

DateTime tokyo(DateTime d) => d.toUtc().add(const Duration(hours: 9));
String jst(DateTime d) {
  final t = tokyo(d);
  String two(int n) => n.toString().padLeft(2, '0');
  return '${t.year}年${t.month}月${t.day}日 ${two(t.hour)}:${two(t.minute)} JST';
}

String? url(Object? v) {
  if (v == null) return null;
  final s = text(v, 2048), p = Uri.tryParse(text(v, 2048));
  if (p == null ||
      p.scheme != 'https' ||
      p.userInfo.isNotEmpty ||
      (p.hasPort && p.port != 443) ||
      !RegExp(r'^[a-z0-9-]+(\.[a-z0-9-]+)+$').hasMatch(p.host) ||
      RegExp(r'^\d+(\.\d+)+$').hasMatch(p.host) ||
      p.queryParameters.keys.any(
        (k) => RegExp(
          r'^(?:token|key|api[_-]?key|signature|auth|secret|x-amz-.+)$',
          caseSensitive: false,
        ).hasMatch(k),
      )) {
    throw const FormatException('link');
  }
  return s;
}

void fixture(Json j) {
  if (j['fixture'] != true) throw const FormatException('fixture');
}

String designation(Object? v) {
  final j = json(v),
      c = text(j['catalog'], 12),
      d = text(j['designation'], 240);
  return c == 'other' ? d : '$c $d';
}

class CatalogEntry {
  CatalogEntry.from(Json j, {bool list = true})
    : key = id(j['id']),
      kind = ContentKind.parse(j['kind']),
      title = text(j['titleJa'], 240),
      summary = text(j['summaryJa']),
      revision = rev(j['revision']),
      published = instant(j['publishedAt']),
      until = instant(j['validUntil']),
      aliases = entries(j['aliases'] ?? []).map((x) => text(x, 240)).toList(),
      identifiers = entries(j['identifiers'] ?? []).map(designation).toList() {
    if ((list && j['verified'] != true) || !published.isBefore(until)) {
      throw const FormatException('verified');
    }
  }
  final String key, title, summary;
  final ContentKind kind;
  final int revision;
  final DateTime published, until;
  final List<String> aliases, identifiers;
  bool current(DateTime now) => !now.isBefore(published) && now.isBefore(until);
}

enum MediaState { image, link, hidden }

class Photo {
  Photo.from(Json j)
    : thumbnail = media(json(j['presentation'])),
      original = media(json(j['original'])),
      metadata = j['metadata'] == null ? const {} : json(j['metadata']);
  static (MediaState, String?, List<String>) media(Json j) {
    if (j['type'] == 'hidden') return (MediaState.hidden, null, const []);
    final allowed = url(j['url']);
    if (allowed == null || !['image', 'link'].contains(j['type'])) {
      throw const FormatException('media');
    }
    return (
      j['type'] == 'image' ? MediaState.image : MediaState.link,
      j['type'] == 'link' ? allowed : null,
      entries(j['credits'], 40).map((x) => text(x, 240)).toList(),
    );
  }

  final (MediaState, String?, List<String>) thumbnail, original;
  final Json metadata;
}

class Claim {
  Claim.from(Json j)
    : statement = text(j['statementJa']),
      nature = switch (j['nature']) {
        'observation' => '観測',
        'interpretation' => '解釈',
        'hypothesis' => '仮説',
        _ => throw const FormatException('nature'),
      },
      evidence = entries(j['evidenceIds']).map(id).toList(),
      values = entries(j['measurements'], 8).map((v) {
        final q = json(json(v)['quantity']),
            n = q['value'],
            u = q['uncertainty'],
            unit = text(q['unit'], 80);
        if (n is! num ||
            !n.isFinite ||
            (u != null && (u is! num || !u.isFinite || u < 0))) {
          throw const FormatException('quantity');
        }
        final method = optional(q['method'], 240),
            frame = optional(q['referenceFrame'], 240);
        return '$n $unit${u == null ? '（誤差未確認）' : ' ± $u'}${method == null ? '' : ' · $method'}${frame == null ? '' : ' · $frame'}';
      }).toList() {
    if (j['verification'] != 'confirmed' || evidence.isEmpty) {
      throw const FormatException('confirmed');
    }
  }
  final String statement, nature;
  final List<String> evidence, values;
}

class CatalogDetail {
  CatalogDetail.from(Json j)
    : entry = CatalogEntry.from(j, list: false),
      checked = instant(j['verifiedAt']),
      correction = j['corrected'] == true,
      source = url(j['primarySourceUrl']),
      credits = entries(j['credits'], 40).map((x) => text(x, 240)).toList(),
      explanation = optional(j['explanationJa']),
      limitations = optional(j['limitationsJa']),
      citations = {
        for (final v in entries(j['citations']))
          id(json(v)['id']): text(json(v)['publisher'], 240),
      },
      claims = entries(j['claims']).map((v) => Claim.from(json(v))).toList(),
      media = entries(j['media'], 12).map((v) => Photo.from(json(v))).toList(),
      terms = entries(j['terminology'], 12)
          .map(
            (v) => (
              text(json(v)['term'], 120),
              text(json(v)['explanationJa'], 240),
            ),
          )
          .toList(),
      fields = kindFields(ContentKind.parse(j['kind']), json(j['detail'])) {
    fixture(j);
    if (j['version'] != 1 ||
        j['locale'] != 'ja-JP' ||
        j['corrected'] is! bool ||
        checked.isBefore(entry.published) ||
        !checked.isBefore(entry.until) ||
        citations.isEmpty ||
        claims.any((c) => c.evidence.any((e) => !citations.containsKey(e)))) {
      throw const FormatException('verified detail');
    }
  }
  final CatalogEntry entry;
  final bool correction;
  final DateTime checked;
  final String? source, explanation, limitations;
  final Map<String, String> citations, fields;
  final List<String> credits;
  final List<Photo> media;
  final List<Claim> claims;
  final List<(String, String)> terms;
  bool current(DateTime now) => entry.current(now) && !now.isBefore(checked);
}

Map<String, String> kindFields(ContentKind kind, Json j) {
  final map = <String, String>{};
  void put(String name, Object? v) {
    if (v != null) map[name] = text(v);
  }

  void range(String name, Object? v) {
    if (v == null) return;
    final w = json(v), a = instant(json(v)['start']), b = instant(w['end']);
    if (b.isBefore(a)) throw const FormatException('range');
    put(name, '${jst(a)} ～ ${jst(b)}');
  }

  switch (kind) {
    case ContentKind.news:
      if (j['occurredOn'] != null) put('出来事の日付', day(j['occurredOn']));
    case ContentKind.research:
      final ids = json(j['identifiers']);
      put('DOI', ids['doi']);
      put('arXiv', ids['arxiv']);
      put('版', j['publishedVersion']);
      put('査読', switch (j['review']) {
        'preprint' => 'プレプリント',
        'peer-reviewed' => '査読済み',
        'unknown' => '未確認',
        _ => throw const FormatException('review'),
      });
    case ContentKind.photo:
      id(j['featuredMediaId']);
      put('写真の説明', j['captionJa']);
    case ContentKind.object:
      put('カタログ番号', entries(j['identifiers']).map(designation).join('・'));
      final aliases = entries(j['aliases']).map(text).toList();
      if (aliases.isNotEmpty) put('別名', aliases.join('・'));
      put(
        '分類',
        const {
          'galaxy': '銀河',
          'nebula': '星雲',
          'cluster': '星団',
          'star': '恒星',
          'planet': '惑星',
          'dwarf-planet': '準惑星',
          'natural-satellite': '衛星',
          'comet': '彗星',
          'asteroid': '小惑星',
          'other': 'その他',
        }[j['classification']],
      );
      put('星座', j['constellation']);
    case ContentKind.fact:
      put('テーマ', j['topic']);
      put('補足', j['limitationsJa']);
    case ContentKind.history:
      if (j['date'] != null) put('史料の日付', json(j['date'])['value']);
      put('原表記', j['historicalLabelJa']);
    case ContentKind.mission:
      put('ミッション', j['missionId']);
      put(
        '状況',
        const {
          'planned': '予定',
          'delayed': '延期',
          'launched': '打ち上げ済み',
          'completed': '完了',
          'unknown': '未確認',
        }[j['milestone']],
      );
      range('予定期間', j['launchWindow']);
    case ContentKind.phenomenon:
      range('現象の期間', j['window']);
      put('地域', j['region']);
      put('見え方', j['visibilityJa']);
    case ContentKind.weather:
      put('種別', switch (j['mode']) {
        'observed' => '観測',
        'forecast' => '予報',
        _ => throw const FormatException('weather mode'),
      });
      put('発表', jst(instant(j['issuedAt'])));
      range('対象期間', j['window']);
    case ContentKind.guide:
      put('テーマ', j['topic']);
      put('観測条件', j['conditionsJa']);
    case ContentKind.seasonal:
      final months = entries(j['months'], 12);
      if (months.isEmpty || months.any((m) => m is! int || m < 1 || m > 12)) {
        throw const FormatException('month');
      }
      put('季節', months.map((m) => '$m月').join('・'));
      put('地域', j['region']);
      put('観測条件', j['conditionsJa']);
    case ContentKind.equipment:
      put('メーカー', j['manufacturer']);
      put('モデル', j['model']);
  }
  return Map.unmodifiable(map);
}

class ReadPage<T> {
  const ReadPage(this.items, this.next);
  final List<T> items;
  final String? next;
  static ReadPage<T> parse<T>(Json j, T Function(Json) convert) {
    fixture(j);
    final next = optional(j['next'], 110);
    if (next != null && !RegExp(r'^[A-Za-z0-9:._~+-]{1,110}$').hasMatch(next)) {
      throw const FormatException('cursor');
    }
    return ReadPage(
      entries(j['items'], 12).map((v) => convert(json(v))).toList(),
      next,
    );
  }
}

class EventEntry {
  EventEntry.from(Json j)
    : key = id(j['stableEventId']),
      title = text(j['title'], 240),
      category = text(j['category'], 80),
      city = optional(j['municipality'], 160),
      venue = optional(j['venue'], 160),
      prefecture = j['prefecture'] as int?,
      start = j['datePrecision'] == 'datetime'
          ? instant(j['startDatetime'])
          : null,
      end = j['endDatetime'] == null ? null : instant(j['endDatetime']),
      date = j['datePrecision'] == 'date'
          ? day(j['startDate'])
          : tokyo(instant(j['startDatetime']))
                .toIso8601String()
                .substring(0, 10),
      checked = instant(j['lastVerifiedAt']),
      until = instant(j['validUntil']),
      source = url(j['officialUrl']),
      reservation = j['reservationRequired'] as bool?,
      fee = optional(j['participationFee'], 160),
      status = text(j['status'], 80),
      facility = optional(j['facilityType'], 80),
      deadline = j['applicationDeadline'] == null
          ? null
          : instant(j['applicationDeadline']) {
    if (j['verificationStatus'] != 'Verified' ||
        j['timezone'] != 'Asia/Tokyo' ||
        !['date', 'datetime'].contains(j['datePrecision']) ||
        !checked.isBefore(until) ||
        (prefecture != null && (prefecture! < 1 || prefecture! > 47)) ||
        (end != null && (start == null || end!.isBefore(start!)))) {
      throw const FormatException('event');
    }
  }
  final String key, title, category, date, status;
  final String? city, venue, facility, fee, source;
  final int? prefecture;
  final bool? reservation;
  final DateTime? start, end, deadline;
  final DateTime checked, until;
  bool current(DateTime now) => !now.isBefore(checked) && now.isBefore(until);
}
