import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/app.dart';
import 'package:hoshizora_hiroba/membership/client.dart';
import 'package:hoshizora_hiroba/project.dart';
import 'package:material_ui/material_ui.dart';

import 'r06_widget_fixture.dart';

Future<void> go(WidgetTester tester, String label) async {
  await tester.tap(find.text(label).last);
  await tester.pumpAndSettle();
}

Future<WidgetMember> app(
  WidgetTester tester, {
  bool allow = true,
  bool signedIn = true,
}) async {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  final test = membershipFixture(allow: allow, signedIn: signedIn);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [communityProvider.overrideWithValue(test.client)],
      child: FoundationApp(hiroba(), database: test.db),
    ),
  );
  await tester.pumpAndSettle();
  return test.client;
}

void main() {
  testWidgets('member help submits an appeal with its moderation reference', (
    tester,
  ) async {
    final client = await app(tester);
    await go(tester, 'マイページ');
    await tester.scrollUntilVisible(find.text('ヘルプ'), 220);
    await tester.ensureVisible(find.text('ヘルプ'));
    await tester.pumpAndSettle();
    await go(tester, 'ヘルプ');
    await go(tester, '非表示の措置に異議を申し立てる');
    await go(tester, '提出する');
    expect(client.sent, isEmpty);
    await tester.enterText(find.widgetWithText(TextField, '措置の受付番号'), '42');
    await tester.enterText(
      find.widgetWithText(TextField, '理由'),
      '投稿の内容を確認してください。',
    );
    await go(tester, '提出する');
    expect(client.sent.single, containsPair('path', '/v1/me/appeals'));
    expect(client.sent.single['body'], {
      'report': 42,
      'body': '投稿の内容を確認してください。',
    });
  });

  testWidgets(
    'signed-in tabs retain board and gallery navigation and gallery requires a picture',
    (tester) async {
      final client = await app(tester);
      await go(tester, 'コミュニティ');
      expect(find.text('はじめての星空観察'), findsOneWidget);
      await go(tester, 'フォトギャラリー');
      expect(find.text('冬のアンドロメダ（合成）'), findsOneWidget);
      await go(tester, '写真を投稿');
      final title = find.widgetWithText(TextFormField, 'タイトル');
      await tester.enterText(title, '写真テスト');
      await tester.ensureVisible(find.text('保存する'));
      await go(tester, '保存する');
      expect(find.text('ギャラリーには写真が1枚以上必要です。'), findsOneWidget);
      expect(client.sent, isEmpty);
    },
  );

  testWidgets('text-only editor sends one idempotent submission', (
    tester,
  ) async {
    final client = await app(tester);
    await go(tester, 'コミュニティ');
    await go(tester, '投稿する');
    await tester.enterText(
      find.widgetWithText(TextFormField, 'タイトル'),
      '観測しました',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, '本文'),
      '写真のない観測報告',
    );
    await tester.ensureVisible(find.text('保存する'));
    await go(tester, '保存する');
    expect(client.sent.single['key'], isA<String>());
    expect(client.sent.single['body'], containsPair('photos', isEmpty));
    expect(find.text('はじめての星空観察'), findsOneWidget);
  });

  testWidgets('consent gate requires both checks before community can load', (
    tester,
  ) async {
    await app(tester, allow: false);
    await go(tester, 'コミュニティ');
    expect(find.text('はじめての星空観察'), findsNothing);
    await go(tester, '同意画面へ');
    expect(
      tester
          .widget<FilledButton>(find.widgetWithText(FilledButton, '同意して続ける'))
          .onPressed,
      isNull,
    );
    await go(tester, '試験用の利用規約に同意する');
    expect(
      tester
          .widget<FilledButton>(find.widgetWithText(FilledButton, '同意して続ける'))
          .onPressed,
      isNull,
    );
    await go(tester, '個人情報の取扱いを確認した');
    await go(tester, '同意して続ける');
    expect(find.text('自分の天体写真'), findsOneWidget);
  });

  testWidgets(
    'guest has public navigation and provider sign-in remains disabled',
    (tester) async {
      await app(tester, signedIn: false);
      await go(tester, 'コミュニティ');
      expect(find.text('投稿する'), findsNothing);
      await go(tester, 'マイページへ');
      expect(
        tester
            .widget<ListTile>(find.widgetWithText(ListTile, 'Appleでログイン'))
            .enabled,
        isFalse,
      );
      expect(
        tester
            .widget<ListTile>(find.widgetWithText(ListTile, 'Googleでログイン'))
            .enabled,
        isFalse,
      );
      await tester.ensureVisible(find.text('ゲストとして天文情報を見る'));
      await go(tester, 'ゲストとして天文情報を見る');
      expect(find.text('天文情報を探す'), findsOneWidget);
    },
  );
}
