import 'dart:io';
import 'dart:ui' show ImageByteFormat;

import 'package:drift/native.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/app.dart';
import 'package:hoshizora_hiroba/placements.dart';
import 'package:hoshizora_hiroba/project.dart';
import 'package:hoshizora_hiroba/store.dart';
import 'package:material_ui/material_ui.dart';

import 'r08_placements_test.dart' show sample;

void main() {
  testWidgets('captures the synthetic home placement preview', (tester) async {
    final root = Directory('D:/Astro-Events-JP').resolveSymbolicLinksSync();
    if (!root.toLowerCase().startsWith('d:')) {
      throw StateError('A D-drive project is required for this capture.');
    }
    final font = FontLoader('R08Preview');
    final file = File('$root/tools/r05/NotoSansJP.ttf');
    font.addFont(Future.value(ByteData.sublistView(file.readAsBytesSync())));
    final icons = FontLoader('MaterialIcons');
    final iconFile = File(
      '$root/tools/r05/flutter/bin/cache/artifacts/material_fonts/materialicons-regular.otf',
    );
    icons.addFont(
      Future.value(ByteData.sublistView(iconFile.readAsBytesSync())),
    );
    await Future.wait([font.load(), icons.load()]);
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final db = FoundationDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    const boundary = ValueKey('r08-preview');
    final now = DateTime.now(), data = sample();
    final at = now.millisecondsSinceEpoch;
    data['asOf'] = at;
    data['eligibleUntil'] = at + 60000;
    (data['notice']! as Map<String, Object?>)['ends'] = at + 60000;
    for (final item in data['ads']! as List<Map<String, Object?>>) {
      item['ends'] = at + 60000;
    }
    await tester.pumpWidget(
      RepaintBoundary(
        key: boundary,
        child: ProviderScope(
          overrides: [
            placementsProvider(homePlacements).overrideWith(
              (ref) => decodePlacements(data, homePlacements, now),
            ),
          ],
          child: FoundationApp(hiroba(fontFamily: 'R08Preview'), database: db),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('重要なお知らせ'), findsOneWidget);
    expect(find.text('広告'), findsOneWidget);
    final output = Directory('$root/reports/dev-r08-flutter')..createSync();
    if (!output.resolveSymbolicLinksSync().toLowerCase().startsWith(
      root.toLowerCase(),
    )) {
      throw StateError('Invalid screenshot destination.');
    }
    final frame = tester.renderObject<RenderRepaintBoundary>(
      find.byKey(boundary),
    );
    await tester.runAsync(() async {
      final raster = await frame.toImage(pixelRatio: 2);
      try {
        final bytes = (await raster.toByteData(format: ImageByteFormat.png))!;
        final folder = output.path;
        File('$folder/01-home-placements.png')
            .writeAsBytesSync(bytes.buffer.asUint8List());
      } finally {
        raster.dispose();
      }
    });
    expect(tester.takeException(), isNull);
  });
}
