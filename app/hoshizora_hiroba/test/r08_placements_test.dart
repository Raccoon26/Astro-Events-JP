import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/models.dart';
import 'package:hoshizora_hiroba/placements.dart';
import 'package:material_ui/material_ui.dart';

final now = DateTime.utc(2026, 12, 7);
final anchor = now.millisecondsSinceEpoch;

Json sample() => {
  'asOf': anchor,
  'eligibleUntil': anchor + 60000,
  'fixture': true,
  'notice': {
    'kind': 'maintenance',
    'title': '試験のお知らせ',
    'body': '合成データです。',
    'ends': anchor + 60000,
  },
  'ads': [
    {
      'slot': 'top',
      'kind': 'house',
      'title': '自社アプリの試験',
      'body': '合成データです。',
      'ends': anchor + 60000,
      'receipt': 'fixture-top',
    },
    {
      'slot': 'bottom',
      'kind': 'banner',
      'title': '一般バナーの試験',
      'body': '合成データです。',
      'ends': anchor + 60000,
      'receipt': 'fixture-bottom',
    },
  ],
};

void main() {
  test('keeps notices and slots separate and suppresses ads on detail', () {
    final placements = decodePlacements(sample(), homePlacements, now);
    expect(placements.keys, [
      PlacementPosition.notice,
      PlacementPosition.top,
      PlacementPosition.bottom,
    ]);
    final detail = decodePlacements(sample(), (
      surface: 'detail',
      category: 'official-photo',
      prefecture: null,
    ), now);
    expect(detail.keys, [PlacementPosition.notice]);
  });

  test('rejects stale responses and removes ended or invalid ads', () {
    final data = sample();
    final ads = data['ads']! as List<Json>;
    ads[0]['ends'] = anchor;
    ads[1]['kind'] = 'direct';
    expect(decodePlacements(data, homePlacements, now).keys, [
      PlacementPosition.notice,
    ]);
    expect(
      decodePlacements(
        data,
        homePlacements,
        now.add(const Duration(minutes: 5)),
      ),
      isEmpty,
    );
  });

  testWidgets('no ads display without an eligible preview client', (
    tester,
  ) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: Scaffold(
            body: Column(
              children: [
                PlacementSlot(homePlacements, PlacementPosition.notice),
                PlacementSlot(homePlacements, PlacementPosition.top),
                PlacementSlot(homePlacements, PlacementPosition.bottom),
                Text('通常のコンテンツ'),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(Card), findsNothing);
    expect(find.text('通常のコンテンツ'), findsOneWidget);
  });

  testWidgets('a failed mock banner provider leaves content usable', (
    tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          placementsProvider(homePlacements).overrideWith(
            (ref) async => throw StateError('mock ad service unavailable'),
          ),
        ],
        child: const MaterialApp(
          home: Scaffold(
            body: Column(
              children: [
                PlacementSlot(homePlacements, PlacementPosition.bottom),
                Text('通常のコンテンツ'),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(Card), findsNothing);
    expect(find.text('通常のコンテンツ'), findsOneWidget);
  });

  testWidgets('preview labels differentiate notices from exactly two ads', (
    tester,
  ) async {
    final clock = DateTime.now();
    final date = clock.millisecondsSinceEpoch;
    final data = sample()
      ..['asOf'] = date
      ..['eligibleUntil'] = date + 60000;
    (data['notice']! as Json)['ends'] = date + 30000;
    for (final ad in data['ads']! as List<Json>) {
      ad['ends'] = date + 30000;
    }
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          placementsProvider(homePlacements).overrideWith(
            (ref) => decodePlacements(data, homePlacements, clock),
          ),
        ],
        child: const MaterialApp(
          home: Scaffold(
            body: Column(
              children: [
                PlacementSlot(homePlacements, PlacementPosition.notice),
                PlacementSlot(homePlacements, PlacementPosition.top),
                PlacementSlot(homePlacements, PlacementPosition.bottom),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('重要なお知らせ'), findsOneWidget);
    expect(find.text('広告 · 自社アプリ'), findsOneWidget);
    expect(find.text('広告'), findsOneWidget);
    await tester.pump(const Duration(seconds: 31));
    expect(find.byType(Card), findsNothing);
  });
}
