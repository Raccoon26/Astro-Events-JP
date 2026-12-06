import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'app.dart';

/// An alternative shell with side navigation and the same route state.
Widget railShell(
  BuildContext context,
  StatefulNavigationShell navigation,
  FoundationConfig config,
) => Scaffold(
  body: SafeArea(
    child: Row(
      children: [
        if (config.tabs.length > 1)
          NavigationRail(
            labelType: NavigationRailLabelType.all,
            selectedIndex: navigation.currentIndex,
            onDestinationSelected: (index) => navigation.goBranch(index),
            destinations: [
              for (final tab in config.tabs)
                NavigationRailDestination(
                  icon: Icon(switch (tab) {
                    'settings' => Icons.settings_outlined,
                    'community' => Icons.forum_outlined,
                    'audio' => Icons.headphones,
                    'gallery' => Icons.photo_library_outlined,
                    _ => Icons.home_outlined,
                  }),
                  label: Text(label(context, tab)),
                ),
            ],
          ),
        Expanded(child: navigation),
      ],
    ),
  ),
);
