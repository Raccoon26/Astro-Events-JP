import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'models.dart';

const sky = Color(0xff0b1426),
    panel = Color(0xff142139),
    raised = Color(0xff25334d),
    border = Color(0xff30415e),
    gold = Color(0xfff6c65c),
    ink = Color(0xfff4f6fb),
    muted = Color(0xffaebbd4);

ThemeData skyTheme({String? family}) {
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
  final theme = ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: sky,
    colorScheme: const ColorScheme.dark(
      primary: gold,
      onPrimary: panel,
      surface: panel,
      onSurface: ink,
      onSurfaceVariant: muted,
      outline: border,
      secondary: Color(0xff83afff),
    ),
    fontFamily: family,
    appBarTheme: const AppBarTheme(
      backgroundColor: sky,
      foregroundColor: ink,
      centerTitle: true,
      elevation: 0,
      scrolledUnderElevation: 0,
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: ButtonStyle(
        minimumSize: const WidgetStatePropertyAll(Size(48, 48)),
        foregroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? gold : muted,
        ),
        backgroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? raised : sky,
        ),
        side: const WidgetStatePropertyAll(BorderSide(color: border)),
      ),
    ),
    cardTheme: CardThemeData(
      color: panel,
      margin: EdgeInsets.zero,
      shape: shape,
      elevation: 0,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: panel,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: border),
      ),
    ),
    chipTheme: ChipThemeData(
      side: const BorderSide(color: border),
      backgroundColor: raised,
      selectedColor: gold,
      secondarySelectedColor: gold,
      showCheckmark: false,
      labelStyle: const TextStyle(color: ink, fontWeight: FontWeight.w600),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(minimumSize: const Size(48, 48)),
    ),
  );
  return theme.copyWith(
    textTheme: theme.textTheme.copyWith(
      headlineMedium: theme.textTheme.headlineMedium?.copyWith(
        color: ink,
        fontWeight: FontWeight.w800,
        letterSpacing: .3,
        height: 1.2,
      ),
      titleLarge: theme.textTheme.titleLarge?.copyWith(
        color: ink,
        fontWeight: FontWeight.w700,
      ),
      titleMedium: theme.textTheme.titleMedium?.copyWith(
        color: ink,
        fontWeight: FontWeight.w700,
      ),
      bodyMedium: theme.textTheme.bodyMedium?.copyWith(
        color: ink,
        height: 1.48,
      ),
      bodySmall: theme.textTheme.bodySmall?.copyWith(
        color: muted,
        height: 1.42,
      ),
    ),
  );
}

const artIcons = <ContentKind, IconData>{
  ContentKind.news: Icons.article_outlined,
  ContentKind.research: Icons.science_outlined,
  ContentKind.photo: Icons.auto_awesome_outlined,
  ContentKind.object: Icons.public_outlined,
  ContentKind.fact: Icons.lightbulb_outline,
  ContentKind.history: Icons.history,
  ContentKind.mission: Icons.rocket_launch_outlined,
  ContentKind.phenomenon: Icons.nights_stay_outlined,
  ContentKind.weather: Icons.wb_twilight_outlined,
  ContentKind.guide: Icons.explore_outlined,
  ContentKind.seasonal: Icons.auto_awesome,
  ContentKind.equipment: Icons.visibility_outlined,
};
const palettes = [
  Color(0xff264a87),
  Color(0xff52317d),
  Color(0xff852b68),
  Color(0xff58509a),
  Color(0xff416385),
  Color(0xff665456),
  Color(0xff283f75),
  Color(0xff584878),
  Color(0xff137068),
  Color(0xff245b6c),
  Color(0xff4b5284),
  Color(0xff5d4668),
];

/// Abstract, procedural sample art. No rights-managed photo is loaded by the app.
class SkyArt extends StatelessWidget {
  const SkyArt({super.key, this.seed = 1, this.hero = false});
  final int seed;
  final bool hero;
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: CustomPaint(painter: _Stars(seed, hero), size: Size.infinite),
  );
}

class _Stars extends CustomPainter {
  const _Stars(this.seed, this.hero);
  final int seed;
  final bool hero;
  @override
  void paint(Canvas canvas, Size s) {
    final r = math.Random(seed), tone = palettes[seed % palettes.length];
    final Rect rect = Offset.zero & s;
    canvas.drawRect(
      rect,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.bottomLeft,
          end: Alignment.topRight,
          colors: [
            const Color(0xff10192d),
            Color.lerp(panel, tone, .50)!,
            const Color(0xff151f3c),
          ],
        ).createShader(rect),
    );
    final center = Offset(s.width * .81, s.height * .44);
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(-.52);
    for (var ring = 0; ring < 12; ring++) {
      final w = s.width * (.64 - ring * .044),
          h = s.height * (1.1 - ring * .085);
      canvas.drawOval(
        Rect.fromCenter(center: Offset.zero, width: w, height: h),
        Paint()..color = tone.withValues(alpha: .075),
      );
    }
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset.zero,
        width: s.width * .095,
        height: s.height * .16,
      ),
      Paint()..color = const Color(0xffd1ace8).withValues(alpha: .31),
    );
    canvas.restore();
    final count = hero ? 115 : 40;
    for (var i = 0; i < count; i++) {
      final x = r.nextDouble() * s.width,
          y = r.nextDouble() * s.height,
          weight = r.nextDouble();
      canvas.drawCircle(
        Offset(x, y),
        .24 + weight * 1.03,
        Paint()..color = ink.withValues(alpha: .10 + weight * .56),
      );
    }
    if (hero) {
      final origin = Offset(s.width * .77, s.height * .25);
      canvas.drawLine(
        origin + const Offset(-6, 0),
        origin + const Offset(6, 0),
        Paint()
          ..color = gold
          ..strokeWidth = 1,
      );
      canvas.drawLine(
        origin + const Offset(0, -6),
        origin + const Offset(0, 6),
        Paint()
          ..color = gold
          ..strokeWidth = 1,
      );
    }
    canvas.drawRect(
      rect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.centerLeft,
          end: Alignment.centerRight,
          colors: [Color(0x6510182b), Color(0x0010182b)],
        ).createShader(rect),
    );
  }

  @override
  bool shouldRepaint(_Stars old) => old.seed != seed || old.hero != hero;
}
