import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';

import 'data.dart';
import 'features/network.dart';
import 'models.dart';
import 'visuals.dart';

String problem(Object? error) => switch (error) {
  ReadHeld(:final reason) => reason,
  ApiFailure(marker: 'withdrawn') => '公開は終了しました',
  ApiFailure(marker: 'restricted') => '利用条件を再確認しています',
  ApiFailure(marker: 'stale') => '情報の更新を待っています',
  ApiFailure(issue: ApiIssue.notFound) => 'この情報は現在表示できません',
  ApiFailure(issue: ApiIssue.rateLimited || ApiIssue.budget) =>
    '利用状況を確認し、少し時間をおいてください',
  ApiFailure(issue: ApiIssue.network) => 'ネットワークに接続できません',
  _ => '情報を読み込めませんでした',
};

/// Expiry can change while a detail remains open. This guard starts no requests.
class CurrentView extends StatefulWidget {
  const CurrentView({
    super.key,
    required this.until,
    required this.clock,
    required this.child,
  });
  final DateTime until;
  final Clock clock;
  final Widget child;
  @override
  State<CurrentView> createState() => _CurrentViewState();
}

class _CurrentViewState extends State<CurrentView> with WidgetsBindingObserver {
  Timer? _timer;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _arm();
  }

  @override
  void didUpdateWidget(CurrentView old) {
    super.didUpdateWidget(old);
    _arm();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      setState(() {});
      _arm();
    }
  }

  void _arm() {
    _timer?.cancel();
    final remaining = widget.until.difference(widget.clock());
    if (remaining > Duration.zero) {
      _timer = Timer(remaining, () {
        if (mounted) {
          setState(() {});
          _arm();
        }
      });
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.clock().isBefore(widget.until)
      ? widget.child
      : const Padding(
          padding: EdgeInsets.all(14),
          child: Advisory('情報の更新を待っています'),
        );
}

class Advisory extends StatelessWidget {
  const Advisory(
    this.message, {
    super.key,
    this.retry,
    this.icon = Icons.info_outline,
  });
  final String message;
  final VoidCallback? retry;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: gold, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Semantics(liveRegion: true, child: Text(message)),
                if (retry != null)
                  TextButton(onPressed: retry, child: const Text('再読み込み')),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key, this.onMore});
  final String title;
  final VoidCallback? onMore;
  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(
        child: Semantics(
          header: true,
          child: Text(title, style: Theme.of(context).textTheme.titleLarge),
        ),
      ),
      if (onMore != null)
        TextButton(
          onPressed: onMore,
          style: TextButton.styleFrom(minimumSize: const Size(48, 48)),
          child: const Text('一覧 ›'),
        ),
    ],
  );
}

class CopyLink extends StatelessWidget {
  const CopyLink(this.link, {super.key});
  final String link;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      SelectableText(
        link,
        style: Theme.of(context).textTheme.bodySmall
            ?.copyWith(color: const Color(0xff83afff)),
      ),
      TextButton.icon(
        onPressed: () async {
          await Clipboard.setData(ClipboardData(text: link));
          if (context.mounted) {
            ScaffoldMessenger.of(context)
                .showSnackBar(const SnackBar(content: Text('出典リンクをコピーしました')));
          }
        },
        icon: const Icon(Icons.copy, size: 16),
        label: const Text('リンクをコピー'),
      ),
    ],
  );
}

class ReaderCard extends StatelessWidget {
  const ReaderCard({
    super.key,
    required this.title,
    this.subtitle,
    this.caption,
    this.onTap,
    this.artSeed = 2,
    this.icon = Icons.auto_awesome_outlined,
  });
  final String title;
  final String? subtitle, caption;
  final VoidCallback? onTap;
  final int artSeed;
  final IconData icon;
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(9),
                child: SizedBox(
                  width: 67,
                  height: 64,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      SkyArt(seed: artSeed),
                      Icon(icon, color: ink.withValues(alpha: .82), size: 23),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: theme.textTheme.titleMedium),
                    if (subtitle != null)
                      Text(
                        subtitle!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall,
                      ),
                    if (caption != null)
                      Text(
                        caption!,
                        style: theme.textTheme.bodySmall?.copyWith(color: gold),
                      ),
                  ],
                ),
              ),
              if (onTap != null)
                const Icon(Icons.chevron_right, color: muted, size: 20),
            ],
          ),
        ),
      ),
    );
  }
}

class ContentCard extends StatelessWidget {
  const ContentCard(this.item, {super.key, this.offline = false});
  final CatalogEntry item;
  final bool offline;
  @override
  Widget build(BuildContext context) => ReaderCard(
    title: item.title,
    subtitle: item.identifiers.isEmpty
        ? item.summary
        : item.identifiers.join(' · '),
    caption: offline ? '保存したサンプル要約' : item.kind.label,
    artSeed: item.kind.index,
    icon: artIcons[item.kind]!,
    onTap: offline
        ? null
        : () => context.push('/information/${item.kind.route}/${item.key}'),
  );
}

class EventCard extends StatelessWidget {
  const EventCard(this.item, {super.key});
  final EventEntry item;
  @override
  Widget build(BuildContext context) => ReaderCard(
    title: item.title,
    subtitle: [
      if (item.prefecture != null) prefectures[item.prefecture! - 1],
      ?item.venue,
    ].join(' · '),
    caption: item.start == null ? item.date : jst(item.start!),
    artSeed: (item.prefecture ?? 7) % 12,
    icon: item.category == 'vtuber'
        ? Icons.live_tv_outlined
        : Icons.event_outlined,
    onTap: () => context.push('/events/${item.key}'),
  );
}

class ReaderList<T> extends StatefulWidget {
  const ReaderList({
    required this.load,
    required this.itemBuilder,
    required this.idOf,
    required this.scrollKey,
    this.header,
    super.key,
  });
  final Future<ReadPage<T>> Function(String? cursor) load;
  final Widget Function(BuildContext, T) itemBuilder;
  final String Function(T) idOf;
  final String scrollKey;
  final Widget? header;
  @override
  State<ReaderList<T>> createState() => _ReaderListState<T>();
}

class _ReaderListState<T> extends State<ReaderList<T>> {
  final List<T> _items = [];
  final Set<String> _seen = {};
  final Set<String> _cursors = {};
  bool _busy = true;
  Object? _error;
  String? _next;
  @override
  void initState() {
    super.initState();
    _fetch(null);
  }

  Future<void> _fetch(String? cursor) async {
    try {
      final page = await widget.load(cursor);
      if (!mounted) return;
      setState(() {
        if (cursor == null) {
          _items.clear();
          _seen.clear();
          _cursors.clear();
        }
        for (final row in page.items) {
          if (_seen.add(widget.idOf(row))) _items.add(row);
        }
        final next = page.next;
        _next = next != null && _cursors.add(next) ? next : null;
        _busy = false;
        _error = null;
      });
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e;
      });
    }
  }

  Future<void> _refresh() async {
    setState(() {
      _busy = true;
      _error = null;
      _items.clear();
      _seen.clear();
      _next = null;
    });
    await _fetch(null);
  }

  @override
  Widget build(BuildContext context) {
    if (_busy && _items.isEmpty) {
      return const Center(
        child: CircularProgressIndicator(semanticsLabel: '読み込み中'),
      );
    }
    if (_error != null && _items.isEmpty) {
      return Padding(
        padding: const EdgeInsets.all(14),
        child: Advisory(
          problem(_error),
          retry: _refresh,
          icon: Icons.cloud_off_outlined,
        ),
      );
    }
    if (_items.isEmpty) {
      return Padding(
        padding: const EdgeInsets.all(14),
        child: Advisory(
          '該当する情報はありません',
          retry: _refresh,
          icon: Icons.search_off,
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _refresh,
      child: ListView.separated(
        key: PageStorageKey(widget.scrollKey),
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 22),
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: _items.length + 1 + (widget.header == null ? 0 : 1),
        separatorBuilder: (_, index) =>
            SizedBox(height: widget.header != null && index == 0 ? 0 : 8),
        itemBuilder: (context, i) {
          if (widget.header case final Widget header) {
            if (i == 0) return header;
            i--;
          }
          if (i < _items.length) return widget.itemBuilder(context, _items[i]);
          if (_busy) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(12),
                child: CircularProgressIndicator(semanticsLabel: '読み込み中'),
              ),
            );
          }
          if (_error != null || _next != null) {
            return FilledButton.tonal(
              onPressed: () {
                final next = _next;
                setState(() => _busy = true);
                _fetch(next);
              },
              child: Text(_error == null ? 'さらに表示' : '続きの読み込みを再試行'),
            );
          }
          return const SizedBox(height: 8);
        },
      ),
    );
  }
}
