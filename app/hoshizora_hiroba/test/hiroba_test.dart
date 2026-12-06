import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:hoshizora_hiroba/app.dart';
import 'package:hoshizora_hiroba/data.dart';
import 'package:hoshizora_hiroba/features/network.dart';
import 'package:hoshizora_hiroba/models.dart';
import 'package:hoshizora_hiroba/project.dart';
import 'package:hoshizora_hiroba/store.dart';
import 'package:hoshizora_hiroba/visuals.dart';

final _payload = decode(File('assets/catalog.json').readAsStringSync());

Future<void> launch(
  WidgetTester tester, {
  Size size = const Size(390, 844),
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  final db = FoundationDatabase(NativeDatabase.memory());
  final repository = CatalogRepository(
    db: db,
    now: () => instant(_payload['clock']),
    client: ApiClient(
      Uri.https('fixture.example.org'),
      transport: FixtureTransport(load: () async => _payload),
    ),
  );
  addTearDown(repository.close);
  addTearDown(db.close);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [repositoryProvider.overrideWithValue(repository)],
      child: FoundationApp(project, database: db),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> tap(WidgetTester tester, String label) async {
  await tester.tap(find.text(label).last);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('five Japanese destinations preserve the two inside community', (
    tester,
  ) async {
    await launch(tester);
    expect(find.text('星空ひろば'), findsOneWidget);
    for (final label in tabNames) {
      expect(find.bySemanticsLabel(label), findsWidgets);
    }
    await tap(tester, 'コミュニティ');
    expect(find.text('交流掲示板'), findsOneWidget);
    expect(find.text('フォトギャラリー'), findsOneWidget);
    await tap(tester, 'フォトギャラリー');
    expect(find.textContaining('まだ利用できません'), findsOneWidget);
    await tap(tester, 'マイページ');
    expect(find.text('ゲストで利用中'), findsOneWidget);
    expect(find.text('フォトギャラリー'), findsNothing);
    await tap(tester, 'コミュニティ');
    expect(find.text('観察した空を共有'), findsOneWidget);
  });
  testWidgets(
    'catalog search shows ambiguous matches and opens related records',
    (tester) async {
      await launch(tester);
      await tap(tester, '検索');
      await tap(tester, 'アンドロメダ');
      expect(find.text('アンドロメダ銀河'), findsOneWidget);
      expect(find.text('アンドロメダ座の合成天体'), findsOneWidget);
      await tap(tester, 'アンドロメダ銀河');
      expect(find.textContaining('第 1 版'), findsOneWidget);
      await tester.ensureVisible(find.text('関連する写真・論文・ニュース'));
      await tap(tester, '関連する写真・論文・ニュース');
      expect(find.text('関連資料'), findsOneWidget);
      expect(find.text('星が生まれる雲のかたち'), findsOneWidget);
    },
  );
  testWidgets('event filter and branch scroll context survive tab changes', (
    tester,
  ) async {
    await launch(tester);
    await tap(tester, 'イベント');
    expect(find.text('星空観望会'), findsOneWidget);
    await tap(tester, 'エリア');
    await tester.scrollUntilVisible(
      find.text('東京都'),
      200,
      scrollable: find.byType(Scrollable).last,
    );
    await tap(tester, '東京都');
    expect(find.text('東京都'), findsOneWidget);
    expect(find.text('プラネタリウム特別上映'), findsNothing);
    await tap(tester, 'ホーム');
    await tap(tester, 'イベント');
    expect(find.text('東京都'), findsOneWidget);
    await tap(tester, '星空観望会');
    expect(find.text('開催情報'), findsOneWidget);
    expect(find.textContaining('事前申込が必要', findRichText: true), findsOneWidget);
  });
  testWidgets(
    'home categories retain all twelve headings and narrow large text stays in bounds',
    (tester) async {
      tester.platformDispatcher.textScaleFactorTestValue = 1.75;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await launch(tester, size: const Size(320, 720));
      expect(find.text('宇宙を、もっと身近に。'), findsOneWidget);
      for (final kind in ContentKind.values) {
        expect(find.text(kind.label), findsWidgets);
      }
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'golden locks the v1/v2 surface, background and selected accent',
    (tester) async {
      tester.view.physicalSize = const Size(96, 32);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      const key = ValueKey('hiroba-design-tokens');
      final theme = skyTheme();
      await tester.pumpWidget(
        RepaintBoundary(
          key: key,
          child: Row(
            textDirection: TextDirection.ltr,
            children: [
              for (final color in [
                theme.scaffoldBackgroundColor,
                theme.colorScheme.surface,
                theme.colorScheme.primary,
              ])
                Expanded(
                  child: ColoredBox(
                    color: color,
                    child: const SizedBox.expand(),
                  ),
                ),
            ],
          ),
        ),
      );
      await expectLater(
        find.byKey(key),
        matchesGoldenFile('goldens/hiroba-palette.png'),
      );
    },
  );
}
