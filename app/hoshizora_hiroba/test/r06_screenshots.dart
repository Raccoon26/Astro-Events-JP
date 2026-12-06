import 'dart:io';
import 'dart:ui' show ImageByteFormat;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/app.dart';
import 'package:hoshizora_hiroba/membership/client.dart';
import 'package:hoshizora_hiroba/project.dart';
import 'package:material_ui/material_ui.dart';

import 'r06_widget_fixture.dart';

void main() {
  testWidgets('captures R06 widgets with synthetic community content on E', (
    tester,
  ) async {
    const root = 'E:/Astro-Events-JP';
    final font = FontLoader('R06Preview')
      ..addFont(
        Future.value(
          ByteData.sublistView(
            File('$root/tools/r05/NotoSansJP.ttf').readAsBytesSync(),
          ),
        ),
      );
    final icons = FontLoader('MaterialIcons')
      ..addFont(
        Future.value(
          ByteData.sublistView(
            File(
              '$root/tools/r05/flutter-src/bin/cache/artifacts/material_fonts/materialicons-regular.otf',
            ).readAsBytesSync(),
          ),
        ),
      );
    await Future.wait([font.load(), icons.load()]);
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final test = membershipFixture();
    const boundary = ValueKey('r06-preview');
    await tester.pumpWidget(
      RepaintBoundary(
        key: boundary,
        child: ProviderScope(
          overrides: [communityProvider.overrideWithValue(test.client)],
          child: FoundationApp(
            hiroba(fontFamily: 'R06Preview'),
            database: test.db,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final folder = Directory('$root/reports/dev-r06-screenshots')
      ..createSync(recursive: true);
    Future<void> go(String label) async {
      await tester.tap(find.text(label).last);
      await tester.pumpAndSettle();
    }

    Future<void> save(String name) async {
      final frame = tester.renderObject<RenderRepaintBoundary>(
        find.byKey(boundary),
      );
      await tester.runAsync(() async {
        final raster = await frame.toImage(pixelRatio: 2);
        try {
          final bytes = await raster.toByteData(format: ImageByteFormat.png);
          File('${folder.path}/$name.png')
              .writeAsBytesSync(bytes!.buffer.asUint8List());
        } finally {
          raster.dispose();
        }
      });
    }

    await go('コミュニティ');
    await save('01-board');
    await go('フォトギャラリー');
    await save('02-gallery');
    await go('写真を投稿');
    await save('03-photo-editor');
    await go('マイページ');
    await save('04-account');
    await test.client.signOut();
    await tester.pumpAndSettle();
    await save('05-login');
    expect(tester.takeException(), isNull);
  });
}
