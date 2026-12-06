import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/membership/science_preferences.dart';
import 'package:hoshizora_hiroba/models.dart';

void main() {
  late Json contract;
  setUp(() {
    contract = json(
      jsonDecode(File('test/r07_science_preferences.json').readAsStringSync()),
    );
  });

  test(
    'all official wire kinds and cross-midnight JST quiet window round-trip',
    () {
      final settings = ScienceInboxPreferences.fromJson(contract);
      expect(settings.categories.length, 12);
      expect(settings.categories[ContentKind.research], ScienceCadence.weekly);
      expect(settings.quietHours, (startLocal: '22:30', endLocal: '07:00'));
      expect(settings.correctionNotices, isTrue);
      expect(settings.toJson(), contract);
    },
  );

  test(
    'rejects Telegram preferences and requires explicit correction consent',
    () {
      expect(
        () => ScienceInboxPreferences.fromJson({
          ...contract,
          'channel': 'telegram',
        }),
        throwsFormatException,
      );
      contract.remove('correctionNotices');
      expect(
        () => ScienceInboxPreferences.fromJson(contract),
        throwsFormatException,
      );
    },
  );

  test(
    'rejects unknown kinds and invalid or indistinguishable JST boundaries',
    () {
      expect(
        () => ScienceInboxPreferences.fromJson({...contract, 'weeklyDay': 8}),
        throwsFormatException,
      );
      expect(
        () =>
            ScienceInboxPreferences.fromJson({...contract, 'dailyAt': '7:30'}),
        throwsFormatException,
      );
      expect(
        () => ScienceInboxPreferences.fromJson({
          ...contract,
          'quietHours': {'startLocal': '07:00', 'endLocal': '07:00'},
        }),
        throwsFormatException,
      );
      final modes = {...json(contract['categories'])}..remove('news');
      modes['community'] = 'daily';
      expect(
        () => ScienceInboxPreferences.fromJson({
          ...contract,
          'categories': modes,
        }),
        throwsFormatException,
      );
    },
  );
}
