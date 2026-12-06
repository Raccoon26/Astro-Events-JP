import '../models.dart';

enum ScienceCadence { off, immediate, daily, weekly }

/// Member inbox preferences. No Telegram recipient or operator capability is accepted.
final class ScienceInboxPreferences {
  ScienceInboxPreferences._({
    required this.enabled,
    required this.revision,
    required this.categories,
    required this.quietHours,
    required this.dailyAt,
    required this.weeklyAt,
    required this.weeklyDay,
    required this.minimumImportance,
    required this.correctionNotices,
  });

  static const wireChannel = 'app-inbox';
  static const timeZone = 'Asia/Tokyo';
  static final _clock = RegExp(r'^(?:[01]\d|2[0-3]):[0-5]\d$');
  final bool enabled, correctionNotices;
  final int revision, weeklyDay, minimumImportance;
  final String dailyAt, weeklyAt;
  final Map<ContentKind, ScienceCadence> categories;
  final ({String startLocal, String endLocal})? quietHours;

  factory ScienceInboxPreferences.fromJson(Object? value) {
    final data = json(value);
    if (data['version'] != 1 ||
        data['channel'] != wireChannel ||
        data['timeZone'] != timeZone ||
        !data.containsKey('quietHours')) {
      throw const FormatException('science inbox contract');
    }
    final modes = json(data['categories']);
    if (modes.length != ContentKind.values.length) {
      throw const FormatException('science inbox categories');
    }
    final quiet = data['quietHours'];
    ({String startLocal, String endLocal})? quietHours;
    if (quiet != null) {
      final window = json(quiet);
      final start = _time(window['startLocal']);
      final end = _time(window['endLocal']);
      if (start == end) throw const FormatException('quiet hours');
      quietHours = (startLocal: start, endLocal: end);
    }
    return ScienceInboxPreferences._(
      enabled: _boolean(data['enabled']),
      revision: rev(data['revision']),
      categories: Map.unmodifiable({
        for (final kind in ContentKind.values)
          kind: ScienceCadence.values.firstWhere(
            (mode) => mode.name == modes[kind.wire],
            orElse: () => throw const FormatException('science inbox cadence'),
          ),
      }),
      quietHours: quietHours,
      dailyAt: _time(data['dailyAt']),
      weeklyAt: _time(data['weeklyAt']),
      weeklyDay: _integer(data['weeklyDay'], 1, 7),
      minimumImportance: _integer(data['minimumImportance'], 0, 100),
      correctionNotices: _boolean(data['correctionNotices']),
    );
  }

  Json toJson() => {
    'version': 1,
    'channel': wireChannel,
    'timeZone': timeZone,
    'enabled': enabled,
    'revision': revision,
    'categories': {
      for (final entry in categories.entries) entry.key.wire: entry.value.name,
    },
    'quietHours': switch (quietHours) {
      final window? => {
        'startLocal': window.startLocal,
        'endLocal': window.endLocal,
      },
      null => null,
    },
    'dailyAt': dailyAt,
    'weeklyAt': weeklyAt,
    'weeklyDay': weeklyDay,
    'minimumImportance': minimumImportance,
    'correctionNotices': correctionNotices,
  };

  static bool _boolean(Object? value) =>
      value is bool ? value : throw const FormatException('flag');
  static int _integer(Object? value, int min, int max) =>
      value is int && value >= min && value <= max
      ? value
      : throw const FormatException('range');
  static String _time(Object? value) =>
      value is String && value.length == 5 && _clock.hasMatch(value)
      ? value
      : throw const FormatException('JST clock');
}
