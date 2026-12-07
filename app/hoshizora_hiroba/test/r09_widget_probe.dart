import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'hiroba_test.dart' as hiroba;

void main() {
  testWidgets('R09 local widget wall-clock probe', (tester) async {
    final timings = <String, List<num>>{};
    Future<void> time(String name, Future<void> Function() action) async {
      final clock = Stopwatch()..start();
      await action();
      (timings[name] ??= []).add(clock.elapsedMicroseconds / 1000);
    }

    await time('mountHome', () => hiroba.launch(tester));
    expect(find.text('星空ひろば'), findsOneWidget);
    for (var sample = 0; sample < 12; sample++) {
      await time('events', () => hiroba.tap(tester, 'イベント'));
      await time('search', () => hiroba.tap(tester, '検索'));
      await time('home', () => hiroba.tap(tester, 'ホーム'));
    }

    Map<String, Object> stats(List<num> samples) {
      samples.sort();
      return {
        'samples': samples.length,
        'p50p95p99MaxMs': [
          0.50,
          0.95,
          0.99,
          1,
        ].map((p) => samples[(p * samples.length).ceil() - 1]).toList(),
      };
    }

    expect(tester.takeException(), isNull);
    stdout.writeln(
      jsonEncode({
        'environment': 'flutter widget test wall clock, simulated frames',
        'routes': timings.map(
          (name, samples) => MapEntry(name, stats(samples)),
        ),
        'rssProcessPeakBytes': ProcessInfo.maxRss,
      }),
    );
  });
}
