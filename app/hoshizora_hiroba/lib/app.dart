import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'store.dart';

typedef FeaturePage = Widget Function(BuildContext context);
typedef FoundationShellBuilder = Widget Function(
  BuildContext context,
  StatefulNavigationShell navigation,
  FoundationConfig config,
);

class FoundationConfig {
  const FoundationConfig({
    required this.id,
    required this.title,
    required this.seed,
    required this.language,
    required this.locales,
    required this.tabs,
    this.pages = const {},
    this.shellBuilder,
    this.storageNamespace,
    this.theme,
    this.darkTheme,
    this.themeMode,
    this.branchRoutes = const {},
    this.debugBanner = true,
  });

  final String id, title, language;
  final int seed;
  final List<String> locales, tabs;
  final Map<String, FeaturePage> pages;
  final FoundationShellBuilder? shellBuilder;
  final String? storageNamespace;
  final ThemeData? theme, darkTheme;
  final ThemeMode? themeMode;
  final Map<String, List<RouteBase>> branchRoutes;
  final bool debugBanner;
}

final databaseProvider = Provider<FoundationDatabase>(
  (ref) => throw StateError('Missing app storage'),
);
final projectProvider = Provider<FoundationConfig>(
  (ref) => throw StateError('Missing configuration'),
);

const _strings = <String, List<String>>{
  'home': ['Home', 'ホーム', '홈'],
  'settings': ['Settings', '設定', '설정'],
  'community': ['Community', '交流', '커뮤니티'],
  'gallery': ['Gallery', 'ギャラリー', '갤러리'],
  'audio': ['Audio', '音声', '오디오'],
  'note': ['Local note', '端末メモ', '로컬 메모'],
  'saved': ['Saved', '保存しました', '저장했습니다'],
  'save': ['Save', '保存', '저장'],
};

String label(BuildContext context, String key) {
  final choices = _strings[key] ?? [key, key, key];
  return choices[switch (Localizations.localeOf(context).languageCode) {
    'ja' => 1,
    'ko' => 2,
    _ => 0,
  }];
}

class FoundationApp extends StatefulWidget {
  const FoundationApp(this.config, {super.key, this.database});

  final FoundationConfig config;
  final FoundationDatabase? database;

  @override
  State<FoundationApp> createState() => _FoundationAppState();
}

class _FoundationAppState extends State<FoundationApp> {
  late Locale _locale = Locale(widget.config.language);
  late final _database =
      widget.database ??
      FoundationDatabase.local(
        widget.config.storageNamespace ?? widget.config.id,
      );
  late final GoRouter _router = GoRouter(
    restorationScopeId: 'router',
    initialLocation: '/${widget.config.tabs.first}',
    errorBuilder: (context, state) => Scaffold(
      body: Center(
        child: TextButton(
          onPressed: () => context.go('/${widget.config.tabs.first}'),
          child: Text(label(context, widget.config.tabs.first)),
        ),
      ),
    ),
    routes: [
      StatefulShellRoute.indexedStack(
        restorationScopeId: 'tabs',
        builder: (context, state, shell) =>
            widget.config.shellBuilder?.call(context, shell, widget.config) ??
            Scaffold(
              appBar: AppBar(title: Text(widget.config.title)),
              body: shell,
              bottomNavigationBar: widget.config.tabs.length < 2
                  ? null
                  : NavigationBar(
                      selectedIndex: shell.currentIndex,
                      onDestinationSelected: (index) => shell.goBranch(index),
                      destinations: [
                        for (final tab in widget.config.tabs)
                          NavigationDestination(
                            icon: Semantics(
                              identifier: 'foundation.tab.$tab',
                              child: Icon(switch (tab) {
                                'settings' => Icons.settings_outlined,
                                'community' => Icons.forum_outlined,
                                'audio' => Icons.headphones,
                                'gallery' => Icons.photo_library_outlined,
                                _ => Icons.home_outlined,
                              }),
                            ),
                            label: label(context, tab),
                          ),
                      ],
                    ),
            ),
        branches: [
          for (final tab in widget.config.tabs)
            StatefulShellBranch(
              restorationScopeId: tab,
              routes: [
                GoRoute(
                  path: '/$tab',
                  builder: (context, state) =>
                      widget.config.pages[tab]?.call(context) ??
                      switch (tab) {
                        'home' => const _Notes(),
                        'settings' => ListView(
                          children: [
                            for (final lang in widget.config.locales)
                              ListTile(
                                title: Text(
                                  const {
                                    'en': 'English',
                                    'ja': '日本語',
                                    'ko': '한국어',
                                  }[lang]!,
                                ),
                                selected: _locale.languageCode == lang,
                                onTap: () =>
                                    setState(() => _locale = Locale(lang)),
                              ),
                          ],
                        ),
                        _ => const SizedBox.shrink(),
                      },
                ),
                ...?widget.config.branchRoutes[tab],
              ],
            ),
        ],
      ),
    ],
  );

  @override
  void dispose() {
    _router.dispose();
    if (widget.database == null) unawaited(_database.close());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ProviderScope(
    overrides: [
      databaseProvider.overrideWithValue(_database),
      projectProvider.overrideWithValue(widget.config),
    ],
    child: MaterialApp.router(
      routerConfig: _router,
      restorationScopeId: 'app',
      debugShowCheckedModeBanner: widget.config.debugBanner,
      title: widget.config.title,
      locale: _locale,
      supportedLocales: widget.config.locales.map(Locale.new).toList(),
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      darkTheme: widget.config.darkTheme,
      themeMode: widget.config.themeMode,
      theme:
          widget.config.theme ??
          ThemeData(
            colorScheme: ColorScheme.fromSeed(
              seedColor: Color(widget.config.seed),
            ),
          ),
    ),
  );
}

class _Notes extends ConsumerStatefulWidget {
  const _Notes();
  @override
  ConsumerState<_Notes> createState() => _NotesState();
}

class _NotesState extends ConsumerState<_Notes> {
  final _controller = TextEditingController();
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    try {
      final value = await ref.read(databaseProvider).read('device', 'note');
      if (mounted) {
        setState(() {
          _controller.text = value ?? '';
          _ready = true;
        });
      }
    } on Exception {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Local storage unavailable')),
        );
      }
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(20),
    children: [
      Semantics(
        identifier: 'foundation.note',
        child: TextField(
          enabled: _ready,
          controller: _controller,
          decoration: InputDecoration(labelText: label(context, 'note')),
        ),
      ),
      const SizedBox(height: 12),
      FilledButton(
        onPressed: !_ready
            ? null
            : () async {
                await ref
                    .read(databaseProvider)
                    .save('device', 'note', _controller.text);
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(label(context, 'saved'))),
                  );
                }
              },
        child: Text(label(context, 'save')),
      ),
    ],
  );
}
