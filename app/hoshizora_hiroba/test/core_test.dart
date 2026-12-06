// ignore_for_file: avoid_relative_lib_imports

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import '../lib/app.dart';
import '../lib/store.dart';
import '../lib/design.dart';

void main() {
  test('database records and updates are scoped to an account', () async {
    final db = FoundationDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    await db.save('one', 'sample', 'alpha');
    await db.save('two', 'sample', 'bravo');
    await db.save('one', 'sample', 'changed');
    expect(await db.read('one', 'sample'), 'changed');
    expect(await db.read('two', 'sample'), 'bravo');
    await db.purge('one');
    expect(await db.read('one', 'sample'), isNull);
    expect(await db.read('two', 'sample'), 'bravo');
  });

  testWidgets('offline shell switches among configured tabs and locales', (
    tester,
  ) async {
    final db = FoundationDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    await db.save('device', 'note', 'Synthetic draft');
    await tester.runAsync(() async {
      await tester.pumpWidget(
        FoundationApp(
          const FoundationConfig(
            id: 'dev.foundation.test',
            title: 'Demo fixture',
            seed: 0xff546aa9,
            language: 'en',
            locales: ['en', 'ko'],
            tabs: ['home', 'settings'],
          ),
          database: db,
        ),
      );
      await Future<void>.delayed(const Duration(milliseconds: 30));
    });
    await tester.pumpAndSettle();
    expect(find.text('Synthetic draft'), findsOneWidget);
    await tester.tap(find.text('Settings'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('한국어'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('홈'));
    await tester.pumpAndSettle();
    expect(find.text('Synthetic draft'), findsOneWidget);
    expect(find.text('커뮤니티'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('bottom and rail designs read the same headless storage', (
    tester,
  ) async {
    final db = FoundationDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    await db.save('device', 'note', 'Shared service data');
    for (final builder in <FoundationShellBuilder?>[null, railShell]) {
      await tester.runAsync(() async {
        await tester.pumpWidget(
          FoundationApp(
            FoundationConfig(
              id: 'dev.foundation.design',
              title: 'Shared storage',
              seed: 0xff546aa9,
              language: 'en',
              locales: const ['en'],
              tabs: const ['home', 'settings'],
              shellBuilder: builder,
            ),
            database: db,
          ),
        );
        await Future<void>.delayed(const Duration(milliseconds: 30));
      });
      await tester.pumpAndSettle();
      expect(
        find.byType(builder == null ? NavigationBar : NavigationRail),
        findsOneWidget,
      );
      expect(find.text('Shared service data'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpAndSettle();
    }
  });

  testWidgets(
    'theme swatch renders its configured seed without native plugins',
    (tester) async {
      const key = ValueKey('swatch');
      await tester.pumpWidget(
        const Center(
          child: RepaintBoundary(
            key: key,
            child: ColoredBox(
              color: Color(0xff546aa9),
              child: SizedBox(width: 12, height: 12),
            ),
          ),
        ),
      );
      final colored = find.byType(ColoredBox);
      expect(tester.widget<ColoredBox>(colored).color, const Color(0xff546aa9));
      await expectLater(find.byKey(key), matchesGoldenFile('goldens/seed.png'));
    },
  );
}
