import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/features/photo_processing.dart';
import 'package:hoshizora_hiroba/membership/client.dart';
import 'package:image/image.dart' as raster;

raster.Image starredSky(int width, int height) {
  final out = raster.Image(width: width, height: height, numChannels: 3);
  final random = Random(9);
  for (final at in out) {
    final dust =
        10 +
        (25 *
                exp(
                  -((at.x - width * .62) / (width * .26)) *
                          ((at.x - width * .62) / (width * .26)) -
                      ((at.y - height * .45) / (height * .28)) *
                          ((at.y - height * .45) / (height * .28)),
                ))
            .round();
    final light = random.nextInt(500) == 0 ? 175 : 0;
    at.setRgb(
      dust + light + random.nextInt(4),
      dust + light,
      dust + light + 9 + random.nextInt(5),
    );
  }
  return out;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('synthetic star and nebulosity photo preserves ratio and bounded quality', () async {
    final source = starredSky(1100, 750);
    final png = Uint8List.fromList(raster.encodePng(source));
    final converted = await processPhotoBytes(
      png,
      namespace: photoNamespace,
      policy: (longest: 900, maxBytes: 800000),
    );
    final output = raster.decodeJpg(converted.full)!;
    final expected = raster.copyResize(
      source,
      width: output.width,
      height: output.height,
      interpolation: raster.Interpolation.average,
    );
    double error = 0;
    for (final actual in output) {
      final target = expected.getPixel(actual.x, actual.y);
      for (final (a, b) in [
        (actual.r, target.r),
        (actual.g, target.g),
        (actual.b, target.b),
      ]) {
        error += (a - b) * (a - b);
      }
    }
    final psnr =
        10 *
        log(255 * 255 / (error / (output.width * output.height * 3))) /
        ln10;
    expect(converted.width, 900);
    expect(
      (converted.width / converted.height - 1100 / 750).abs(),
      lessThan(.005),
    );
    expect(raster.decodeJpg(converted.thumb)!.width, 400);
    expect(
      converted.full.length + converted.thumb.length,
      lessThan(png.length),
    );
    expect(psnr, greaterThan(29.0));
    // ignore: avoid_print
    print(
      'R06 synthetic photo: ${png.length} B source, ${converted.full.length} B full, ${converted.thumb.length} B thumbnail, PSNR ${psnr.toStringAsFixed(2)} dB',
    );
  });

  test('HEIF marker delegates to the native channel and re-encodes bounded JPEG variants', () async {
    final input = Uint8List.fromList([
      0,
      0,
      0,
      20,
      102,
      116,
      121,
      112,
      104,
      101,
      105,
      99,
      0,
      0,
      0,
      0,
      109,
      105,
      102,
      49,
    ]);
    final channel = const MethodChannel('dev.raccoon26.hoshizorahiroba/photos');
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    bool delegated = false;
    messenger.setMockMethodCallHandler(channel, (call) async {
      delegated = true;
      expect(call.method, 'convertHeic');
      expect(call.arguments, input);
      return Uint8List.fromList(raster.encodeJpg(starredSky(260, 180)));
    });
    addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
    final result = await processPhotoBytes(input, namespace: photoNamespace);
    expect(delegated, isTrue);
    expect(raster.decodeJpg(result.full)!.height, 180);
    expect(String.fromCharCodes(result.full), isNot(contains('Exif')));
  });

  test('EXIF orientation is applied before clean avatar cropping', () async {
    final source = starredSky(160, 80);
    source.exif.imageIfd.orientation = 6;
    final jpeg = Uint8List.fromList(raster.encodeJpg(source));
    final normal = await processPhotoBytes(jpeg, namespace: photoNamespace);
    expect(normal.width, 80);
    expect(normal.height, 160);
    expect(String.fromCharCodes(normal.full), isNot(contains('Exif')));
    final avatar = await processPhotoBytes(
      jpeg,
      namespace: photoNamespace,
      avatar: true,
    );
    expect(avatar.width, avatar.height);
    expect(avatar.thumb, isEmpty);
  });

  test('rejects invalid image signatures and over-size source bytes', () async {
    await expectLater(
      processPhotoBytes(Uint8List(50), namespace: photoNamespace),
      throwsA(isA<PhotoProblem>()),
    );
    await expectLater(
      processPhotoBytes(Uint8List(sourceLimit + 1), namespace: photoNamespace),
      throwsA(isA<PhotoProblem>()),
    );
  });
}
