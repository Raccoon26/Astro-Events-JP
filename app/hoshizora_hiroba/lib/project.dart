import 'package:material_ui/material_ui.dart';
import 'package:go_router/go_router.dart';

import 'app.dart';
import 'browse_pages.dart';
import 'info_pages.dart';
import 'membership/board.dart';
import 'membership/editor.dart';
import 'membership/profile.dart';
import 'membership/search.dart';
import 'membership/widgets.dart';
import 'models.dart';
import 'visuals.dart';

const appId = 'dev.raccoon26.hoshizorahiroba';

const tabNames = ['ホーム', 'イベント', 'コミュニティ', '検索', 'マイページ'];
const tabIcons = [
  Icons.home_outlined,
  Icons.calendar_today_outlined,
  Icons.forum_outlined,
  Icons.search,
  Icons.person_outline,
];
const tabs = ['home', 'events', 'community', 'search', 'profile'];

final project = hiroba();
FoundationConfig hiroba({String? fontFamily}) => FoundationConfig(
  id: appId,
  title: '星空ひろば',
  seed: 0xfff6c65c,
  language: 'ja',
  locales: const ['ja'],
  tabs: tabs,
  debugBanner: false,
  storageNamespace: appId,
  theme: skyTheme(family: fontFamily),
  themeMode: ThemeMode.dark,
  darkTheme: skyTheme(family: fontFamily),
  shellBuilder: (context, navigation, _) => _HirobaShell(navigation),
  pages: {
    'home': (_) => const HomePage(),
    'events': (_) => const EventsPage(),
    'community': (_) => const CommunityPage(),
    'search': (_) => const SearchPage(),
    'profile': (_) => const AccountPage(fallback: ProfilePage()),
  },
  branchRoutes: {
    'home': [
      GoRoute(
        path: '/information/:kind',
        builder: (_, state) => _kindPage(state, (kind) => CatalogPage(kind)),
        routes: [
          GoRoute(
            path: ':id',
            builder: (_, state) => _kindPage(
              state,
              (kind) => DetailPage(kind, id(state.pathParameters['id'])),
            ),
            routes: [
              GoRoute(
                path: 'related',
                builder: (_, state) => _kindPage(
                  state,
                  (kind) => kind == ContentKind.object
                      ? RelatedPage(id(state.pathParameters['id']))
                      : const _Unavailable(),
                ),
              ),
            ],
          ),
        ],
      ),
    ],
    'events': [
      GoRoute(
        path: '/events/:id',
        builder: (_, state) =>
            _checked(() => EventDetailPage(id(state.pathParameters['id']))),
      ),
    ],
    'community': [
      GoRoute(
        path: '/community/compose',
        builder: (_, state) => MembershipGate(
          builder: (client) => PostEditor(
            client,
            gallery: state.uri.queryParameters['kind'] == 'gallery',
            post: int.tryParse(state.uri.queryParameters['id'] ?? ''),
          ),
        ),
      ),
      GoRoute(
        path: '/community/posts/:post',
        builder: (_, state) {
          final post = int.tryParse(state.pathParameters['post'] ?? '');
          return post == null || post <= 0
              ? const _Unavailable()
              : MembershipGate(builder: (client) => ThreadPage(client, post));
        },
      ),
      GoRoute(
        path: '/community/member/:id',
        builder: (_, state) => _checked(() {
          final target = id(state.pathParameters['id']);
          return MembershipGate(
            builder: (client) => PersonPage(client, target),
          );
        }),
      ),
    ],
    'search': [
      GoRoute(
        path: '/search/results',
        builder: (_, state) =>
            SearchResultsPage(state.uri.queryParameters['q'] ?? ''),
      ),
      GoRoute(
        path: '/search/community',
        builder: (_, state) => MembershipGate(
          builder: (client) =>
              CommunitySearch(client, state.uri.queryParameters['q'] ?? ''),
        ),
      ),
    ],
    'profile': [
      GoRoute(
        path: '/profile/section/:section',
        builder: (_, state) => MembershipGate(
          builder: (client) =>
              AccountSection(client, state.pathParameters['section'] ?? ''),
        ),
      ),
    ],
  },
);

Widget _kindPage(GoRouterState state, Widget Function(ContentKind) make) =>
    _checked(() => make(ContentKind.fromRoute(state.pathParameters['kind'])));
Widget _checked(Widget Function() make) {
  try {
    return make();
  } on FormatException {
    return const _Unavailable();
  }
}

class _Unavailable extends StatelessWidget {
  const _Unavailable();
  @override
  Widget build(BuildContext context) => Center(
    child: TextButton(
      onPressed: () => context.go('/home'),
      child: const Text('ホームに戻る'),
    ),
  );
}

class _HirobaShell extends StatelessWidget {
  const _HirobaShell(this.navigation);
  final StatefulNavigationShell navigation;
  @override
  Widget build(BuildContext context) {
    final selected = navigation.currentIndex,
        title = selected == 0 ? '星空ひろば' : tabNames[selected];
    return Scaffold(
      appBar: AppBar(
        leading: const ExcludeSemantics(
          child: Icon(Icons.auto_awesome_outlined, color: gold),
        ),
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            tooltip: 'サンプル表示について',
            icon: const Icon(Icons.info_outline),
            onPressed: () => showDialog<void>(
              context: context,
              builder: (context) => AlertDialog(
                title: const Text('サンプル表示'),
                content: const Text('閲覧機能の確認用に作成した合成資料です。実際のイベントや予報には使用できません。'),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(context),
                    child: const Text('閉じる'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 760),
            child: navigation,
          ),
        ),
      ),
      bottomNavigationBar: DecoratedBox(
        decoration: const BoxDecoration(
          color: Color(0xff101b30),
          border: Border(top: BorderSide(color: border)),
        ),
        child: SafeArea(
          top: false,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              for (var i = 0; i < tabs.length; i++)
                Expanded(
                  child: Semantics(
                    label: tabNames[i],
                    selected: selected == i,
                    button: true,
                    identifier: 'hiroba.tab.${tabs[i]}',
                    excludeSemantics: true,
                    child: InkWell(
                      onTap: () => navigation.goBranch(
                        i,
                        initialLocation: i == selected,
                      ),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(
                          minHeight: 67,
                          minWidth: 48,
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              height: 2,
                              width: 40,
                              color: selected == i ? gold : Colors.transparent,
                            ),
                            const SizedBox(height: 8),
                            Icon(
                              tabIcons[i],
                              color: selected == i ? gold : muted,
                              size: 23,
                            ),
                            const SizedBox(height: 4),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 2,
                              ),
                              child: Text(
                                tabNames[i],
                                textAlign: TextAlign.center,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 10.5,
                                  color: selected == i ? gold : muted,
                                  fontWeight: selected == i
                                      ? FontWeight.w700
                                      : FontWeight.w500,
                                ),
                              ),
                            ),
                            const SizedBox(height: 6),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
