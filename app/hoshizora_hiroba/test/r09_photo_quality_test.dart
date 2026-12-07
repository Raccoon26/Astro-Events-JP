import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/features/photo_processing.dart';
import 'package:image/image.dart' as image;

const specimens = ['stars', 'galaxy', 'nebula', 'moon', 'planet', 'faint'];

image.Image specimen(String name) {
  const width = 1024, height = 640;
  final scene = image.Image(width: width, height: height);
  final random = math.Random(147);
  for (var y = 0; y < height; y++) {
    for (var x = 0; x < width; x++) {
      final u = (x - width / 2) / (width / 2);
      final v = (y - height / 2) / (height / 2);
      final r = math.sqrt(u * u + v * v);
      final haze = math.exp(-4 * (u * u + v * v));
      final grain = random.nextInt(6);
      final bases = switch (name) {
        'stars' => (8.0, 8.0, 12.0),
        'galaxy' => (
          8 + 130 * math.exp(-18 * (u * u + 2.4 * v * v)),
          9 + 90 * haze,
          13 + 120 * haze,
        ),
        'nebula' => (7 + 60 * haze, 8 + 15 * haze, 14 + 75 * haze),
        'moon' =>
          r < 0.66
              ? (150 + 52 * u, 150 + 52 * u, 153 + 52 * u)
              : (6.0, 6.0, 10.0),
        'planet' =>
          r < 0.43
              ? (
                  190 + 20 * math.sin(38 * v),
                  148 + 20 * math.sin(38 * v),
                  106.0,
                )
              : (6.0, 6.0, 9.0),
        _ => (7 + 8 * haze, 7 + 8 * haze, 11 + 9 * haze),
      };
      final line = name == 'faint' && (x + y * 3) % 79 == 0 ? 6 : 0;
      scene.setPixelRgb(
        x,
        y,
        (bases.$1 + grain + line).round(),
        (bases.$2 + grain + line).round(),
        (bases.$3 + grain + line).round(),
      );
    }
  }
  for (var i = 0; i < 350; i++) {
    final x = random.nextInt(width), y = random.nextInt(height);
    final brightness = 75 + random.nextInt(145);
    if (name != 'moon' && name != 'planet') {
      scene.setPixelRgb(x, y, brightness, brightness, brightness);
    }
  }
  return scene;
}

({double psnr, double lumaSsim}) compare(image.Image raw, image.Image encoded) {
  final reference = raw.width == encoded.width && raw.height == encoded.height
      ? raw
      : image.copyResize(
          raw,
          width: encoded.width,
          height: encoded.height,
          interpolation: image.Interpolation.average,
        );
  var squared = 0.0, aSum = 0.0, bSum = 0.0;
  var aa = 0.0, bb = 0.0, ab = 0.0;
  final n = encoded.width * encoded.height;
  for (var y = 0; y < encoded.height; y++) {
    for (var x = 0; x < encoded.width; x++) {
      final a = reference.getPixel(x, y), b = encoded.getPixel(x, y);
      squared +=
          math.pow(a.r - b.r, 2) +
          math.pow(a.g - b.g, 2) +
          math.pow(a.b - b.b, 2);
      final av = a.luminance.toDouble(), bv = b.luminance.toDouble();
      aSum += av;
      bSum += bv;
      aa += av * av;
      bb += bv * bv;
      ab += av * bv;
    }
  }
  final a = aSum / n, b = bSum / n;
  final ssim =
      (2 * a * b + 6.5025) *
      (2 * (ab / n - a * b) + 58.5225) /
      ((a * a + b * b + 6.5025) * (aa / n - a * a + bb / n - b * b + 58.5225));
  final error = squared / (3 * n);
  return (
    psnr: error == 0 ? 99 : 10 * math.log(65025 / error) / math.ln10,
    lumaSsim: ssim,
  );
}

void main() {
  for (final name in specimens) {
    test('R09 quality for synthetic $name', () async {
      final original = specimen(name);
      final png = image.encodePng(original);
      final before = ProcessInfo.currentRss;
      final timer = Stopwatch()..start();
      final result = await processPhotoBytes(png, namespace: 'r09-measurement');
      timer.stop();
      final after = ProcessInfo.currentRss;
      final full = image.decodeJpg(result.full)!;
      final thumb = image.decodeJpg(result.thumb)!;
      final quality = compare(original, full);
      expect(result.full.length, lessThanOrEqualTo(800000));
      expect(result.thumb.length, lessThanOrEqualTo(90000));
      expect((full.width, full.height), (1024, 640));
      expect((thumb.width, thumb.height), (400, 250));
      expect(full.exif.isEmpty, isTrue);
      expect(thumb.exif.isEmpty, isTrue);
      expect(quality.psnr, greaterThan(25));
      final preview = compare(original, thumb);
      stdout.writeln(
        jsonEncode({
          'fixture': name,
          'pngBytes': png.length,
          'fullBytes': result.full.length,
          'thumbBytes': result.thumb.length,
          'fullPsnr': quality.psnr,
          'fullGlobalLumaSsim': quality.lumaSsim,
          'thumbPsnr': preview.psnr,
          'thumbGlobalLumaSsim': preview.lumaSsim,
          'processingMs': timer.elapsedMicroseconds / 1000,
          'rssBeforeBytes': before,
          'rssAfterBytes': after,
          'processPeakRssBytes': ProcessInfo.maxRss,
        }),
      );
    });
  }
}
