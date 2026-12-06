// ignore_for_file: avoid_relative_lib_imports

import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as image;
import 'package:image_picker/image_picker.dart';

import '../lib/features/photo_processing.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'configured photo size is applied and source metadata is omitted',
    () async {
      final raster = image.Image(width: 256, height: 128);
      final file = XFile.fromData(
        Uint8List.fromList(image.encodePng(raster)),
        name: 'synthetic.png',
      );
      final converted = await processPicked(
        file,
        namespace: 'dev.foundation.test',
        policy: (longest: 128, maxBytes: 100000),
      );
      expect(converted.width, 128);
      expect(converted.height, 64);
      expect(converted.hash.length, 64);
      expect(converted.full.length, lessThan(100000));
      expect(String.fromCharCodes(converted.full).contains('Exif'), isFalse);
    },
  );
}
