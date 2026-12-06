import 'dart:io';
import 'dart:ui' show ImageByteFormat;

import 'package:drift/native.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:hoshizora_hiroba/app.dart';
import 'package:hoshizora_hiroba/data.dart';
import 'package:hoshizora_hiroba/features/network.dart';
import 'package:hoshizora_hiroba/models.dart';
import 'package:hoshizora_hiroba/project.dart';
import 'package:hoshizora_hiroba/store.dart';

void main() {
  testWidgets('capture actual widget previews on the E drive', (tester) async {
    const root = 'E:/Astro-Events-JP';
    final font = File('$root/tools/r05/NotoSansJP.ttf');
    final output = Directory('$root/reports/dev-r05-screenshots');
    final fontLoader = FontLoader('HirobaPreview')
      ..addFont(Future.value(ByteData.sublistView(font.readAsBytesSync())));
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
    await Future.wait([fontLoader.load(), icons.load()]);
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final db = FoundationDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    final fixture = decode(File('assets/catalog.json').readAsStringSync());
    final repo = CatalogRepository(
      db: db,
      now: () => instant(fixture['clock']),
      client: ApiClient(
        Uri.https('fixture.example.org'),
        transport: FixtureTransport(load: () async => fixture),
      ),
    );
    addTearDown(repo.close);
    const key = ValueKey('preview');
    await tester.pumpWidget(
      RepaintBoundary(
        key: key,
        child: ProviderScope(
          overrides: [repositoryProvider.overrideWithValue(repo)],
          child: FoundationApp(
            hiroba(fontFamily: 'HirobaPreview'),
            database: db,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    output.createSync(recursive: true);
    Future<void> save(String name) async {
      final view = tester.renderObject<RenderRepaintBoundary>(find.byKey(key));
      await tester.runAsync(() async {
        final shot = await view.toImage(pixelRatio: 2);
        try {
          final bytes = await shot.toByteData(format: ImageByteFormat.png);
          if (bytes == null) throw StateError('Screenshot failed');
          File('${output.path}/$name.png')
              .writeAsBytesSync(bytes.buffer.asUint8List());
        } finally {
          shot.dispose();
        }
      });
    }

    Future<void> go(String label) async {
      await tester.tap(find.text(label).last);
      await tester.pumpAndSettle();
    }

    await save('01-home');
    await go('イベント');
    await save('02-events');
    await go('星空観望会');
    await save('03-event-detail');
    await go('検索');
    await go('アンドロメダ');
    await save('04-search');
    expect(tester.takeException(), isNull);
  });
}
