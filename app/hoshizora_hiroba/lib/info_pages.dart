import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'components.dart';
import 'data.dart';
import 'models.dart';
import 'membership/profile.dart';
import 'placements.dart';
import 'visuals.dart';

final homeFeed = FutureProvider.autoDispose(
  (ref) => ref.watch(repositoryProvider).feed(),
);
final homeEvents = FutureProvider.autoDispose(
  (ref) => ref.watch(repositoryProvider).events(),
);

class HomePage extends ConsumerWidget {
  const HomePage({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(homeFeed),
        events = ref.watch(homeEvents),
        theme = Theme.of(context);
    final values = feed.value?.page.items ?? const <CatalogEntry>[];
    Widget block(
      String title,
      Iterable<CatalogEntry> items,
      ContentKind kind,
    ) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionTitle(
          title,
          onMore: () => context.push('/information/${kind.route}'),
        ),
        if (items.isEmpty)
          const Text('表示できるサンプル資料はありません', style: TextStyle(color: muted))
        else
          ...items
              .take(2)
              .map(
                (i) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: ContentCard(i, offline: feed.value?.offlineAt != null),
                ),
              ),
      ],
    );
    return Column(
      children: [
        Expanded(
          child: RefreshIndicator(
            onRefresh: () async {
              ref.invalidate(homeFeed);
              ref.invalidate(homeEvents);
              ref.invalidate(placementsProvider(homePlacements));
              await Future.wait([
                ref
                    .read(homeFeed.future)
                    .then<void>((_) {}, onError: (Object _) {}),
                ref
                    .read(homeEvents.future)
                    .then<void>((_) {}, onError: (Object _) {}),
              ]);
            },
            child: ListView(
              key: const PageStorageKey('home-feed'),
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
              children: [
                const PlacementSlot(homePlacements, PlacementPosition.notice),
                const PlacementSlot(homePlacements, PlacementPosition.top),
                ClipRRect(
                  borderRadius: BorderRadius.circular(16),
                  child: Stack(
                    children: [
                      const Positioned.fill(child: SkyArt(seed: 5, hero: true)),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 17, 15, 20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '星空ひろば · サンプル',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: gold,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              '宇宙を、もっと身近に。',
                              style: theme.textTheme.headlineMedium,
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '天文ニュース、観測会、夜空の見どころ。',
                              style: theme.textTheme.bodyMedium,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 18),
                const SectionTitle('天文情報を探す'),
                const SizedBox(height: 9),
                LayoutBuilder(
                  builder: (context, bounds) {
                    final large =
                        MediaQuery.textScalerOf(context).scale(14) > 19;
                    final columns = large || bounds.maxWidth < 320
                        ? 2
                        : bounds.maxWidth > 650
                        ? 4
                        : 3;
                    final width =
                        (bounds.maxWidth - (columns - 1) * 7) / columns;
                    return Wrap(
                      spacing: 7,
                      runSpacing: 7,
                      children: [
                        for (final kind in ContentKind.values)
                          SizedBox(width: width, child: _CategoryTile(kind)),
                      ],
                    );
                  },
                ),
                const SizedBox(height: 13),
                SectionTitle('近日のイベント', onMore: () => context.go('/events')),
                events.when(
                  data: (page) => page.items.isEmpty
                      ? const Advisory('対象のイベントはありません')
                      : EventCard(page.items.first),
                  error: (e, _) => Advisory(
                    problem(e),
                    retry: () => ref.invalidate(homeEvents),
                  ),
                  loading: () => const LinearProgressIndicator(
                    semanticsLabel: 'イベントを読み込み中',
                  ),
                ),
                const SizedBox(height: 13),
                if (feed.value?.offlineAt case final DateTime at)
                  Advisory(
                    'オフライン · ${jst(at)} の保存要約です。公開状況は接続後に再確認してください。',
                    retry: () => ref.invalidate(homeFeed),
                    icon: Icons.cloud_off_outlined,
                  ),
                if (feed.hasError)
                  Advisory(
                    problem(feed.error),
                    retry: () => ref.invalidate(homeFeed),
                  ),
                if (feed.isLoading)
                  const LinearProgressIndicator(semanticsLabel: '天文情報を読み込み中'),
                if (values.isNotEmpty) ...[
                  block(
                    '最新の天文ニュース',
                    values.where((i) => i.kind == ContentKind.news),
                    ContentKind.news,
                  ),
                  block(
                    '研究・論文',
                    values.where((i) => i.kind == ContentKind.research),
                    ContentKind.research,
                  ),
                  block(
                    '公式天体写真',
                    values.where((i) => i.kind == ContentKind.photo),
                    ContentKind.photo,
                  ),
                  block(
                    '天文現象',
                    values.where((i) => i.kind == ContentKind.phenomenon),
                    ContentKind.phenomenon,
                  ),
                  block(
                    '宇宙天気',
                    values.where((i) => i.kind == ContentKind.weather),
                    ContentKind.weather,
                  ),
                ],
              ],
            ),
          ),
        ),
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 14),
          child: PlacementSlot(homePlacements, PlacementPosition.bottom),
        ),
      ],
    );
  }
}

class _CategoryTile extends StatelessWidget {
  const _CategoryTile(this.kind);
  final ContentKind kind;
  @override
  Widget build(BuildContext context) => Material(
    color: panel,
    borderRadius: BorderRadius.circular(11),
    clipBehavior: Clip.antiAlias,
    child: InkWell(
      onTap: () => context.push('/information/${kind.route}'),
      child: Stack(
        children: [
          Positioned.fill(child: SkyArt(seed: kind.index)),
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 8, 6, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(artIcons[kind], size: 17, color: gold),
                const SizedBox(height: 8),
                Text(
                  kind.label,
                  style: const TextStyle(
                    fontSize: 12,
                    color: ink,
                    fontWeight: FontWeight.w700,
                    height: 1.18,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

class CatalogPage extends ConsumerWidget {
  const CatalogPage(this.kind, {super.key});
  final ContentKind kind;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Column(
    children: [
      ReaderHeading(kind.label, icon: artIcons[kind]!),
      Expanded(
        child: ReaderList<CatalogEntry>(
          key: ValueKey(kind),
          scrollKey: 'catalog-${kind.wire}',
          idOf: (i) => i.key,
          load: (cursor) async =>
              (await ref
                      .read(repositoryProvider)
                      .feed(kind: kind, cursor: cursor))
                  .page,
          itemBuilder: (_, item) => ContentCard(item),
        ),
      ),
    ],
  );
}

class ReaderHeading extends StatelessWidget {
  const ReaderHeading(
    this.title, {
    super.key,
    this.icon = Icons.auto_awesome_outlined,
  });
  final String title;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(5, 1, 14, 4),
    child: Row(
      children: [
        if (context.canPop())
          const BackButton()
        else ...[
          const SizedBox(width: 9),
          Icon(icon, color: gold),
          const SizedBox(width: 10),
        ],
        Expanded(
          child: Semantics(
            header: true,
            child: Text(title, style: Theme.of(context).textTheme.titleLarge),
          ),
        ),
      ],
    ),
  );
}

class DetailPage extends ConsumerStatefulWidget {
  const DetailPage(this.kind, this.keyValue, {super.key});
  final ContentKind kind;
  final String keyValue;
  @override
  ConsumerState<DetailPage> createState() => _DetailPageState();
}

class _DetailPageState extends ConsumerState<DetailPage> {
  AsyncValue<DetailView>? refreshed;
  Object? refreshedScope;

  @override
  void didUpdateWidget(DetailPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.keyValue != oldWidget.keyValue ||
        widget.kind != oldWidget.kind) {
      refreshed = null;
      refreshedScope = null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final kind = widget.kind;
    final key = (widget.keyValue, kind == ContentKind.object);
    final initial = ref.watch(detailProvider(key));
    final state = identical(refreshedScope, initial.asData?.value.scope)
        ? refreshed ?? initial
        : initial;
    return Column(
      children: [
        ReaderHeading(kind.label, icon: artIcons[kind]!),
        Expanded(
          child: state.when(
            data: (view) {
              final d = view.content.detail;
              if (d.entry.kind != kind) return const Advisory('情報の種類を確認できません');
              return CurrentView(
                until: d.entry.until,
                clock: ref.watch(repositoryProvider).now,
                child: RefreshIndicator(
                  onRefresh: () async {
                    final next = await AsyncValue.guard(() async {
                      final content = await ref
                          .read(repositoryProvider)
                          .visibleDetail(
                            key.$1,
                            view.scope,
                            object: key.$2,
                            current: view.content,
                          );
                      return (scope: view.scope, content: content);
                    });
                    if (!mounted ||
                        key.$1 != widget.keyValue ||
                        kind != widget.kind) {
                      return;
                    }
                    if (!identical(
                      view.scope,
                      ref.read(detailProvider(key)).asData?.value.scope,
                    )) {
                      return;
                    }
                    setState(() {
                      refreshedScope = view.scope;
                      refreshed = next;
                    });
                  },
                  child: _DetailBody(d),
                ),
              );
            },
            loading: () => const Center(
              child: CircularProgressIndicator(semanticsLabel: '詳細を読み込み中'),
            ),
            error: (e, _) => Padding(
              padding: const EdgeInsets.all(14),
              child: Advisory(
                problem(e),
                retry: () {
                  setState(() {
                    refreshedScope = null;
                    refreshed = null;
                  });
                  ref.invalidate(detailProvider(key));
                },
                icon: Icons.info_outline,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _DetailBody extends StatelessWidget {
  const _DetailBody(this.value);
  final CatalogDetail value;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 24),
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: SizedBox(
            height: 119,
            child: Stack(
              fit: StackFit.expand,
              children: [
                SkyArt(seed: value.entry.kind.index, hero: true),
                Align(
                  alignment: Alignment.centerRight,
                  child: Padding(
                    padding: const EdgeInsets.only(right: 22),
                    child: Icon(
                      artIcons[value.entry.kind],
                      size: 40,
                      color: gold,
                    ),
                  ),
                ),
                const Positioned(
                  left: 12,
                  bottom: 10,
                  child: Text(
                    'サンプルイラスト',
                    style: TextStyle(color: muted, fontSize: 11),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 13),
        Semantics(
          header: true,
          child: Text(value.entry.title, style: t.headlineMedium),
        ),
        const SizedBox(height: 6),
        Text(
          '検証済み（サンプル） · ${jst(value.checked)}',
          style: t.bodySmall?.copyWith(color: gold),
        ),
        Text('公開 ${jst(value.entry.published)}', style: t.bodySmall),
        Text(
          '確認期限 ${jst(value.entry.until)} · 第 ${value.entry.revision} 版',
          style: t.bodySmall,
        ),
        if (value.correction) ...[
          const SizedBox(height: 10),
          const Advisory('訂正済み · 現在の版を表示しています'),
        ],
        const SizedBox(height: 12),
        Text(value.entry.summary),
        ReadingSave('content', '${value.entry.kind.route}--${value.entry.key}'),
        if (value.entry.kind == ContentKind.object)
          TextButton.icon(
            onPressed: () => context.push(
              '/information/${value.entry.kind.route}/${value.entry.key}/related',
            ),
            icon: const Icon(Icons.stars_outlined),
            label: const Text('関連する写真・論文・ニュース'),
          ),
        if (value.fields.isNotEmpty)
          ReaderPanel('基本情報', [
            for (final field in value.fields.entries)
              EntryLine(field.key, field.value),
          ]),
        if (value.explanation != null || value.limitations != null)
          ReaderPanel('科学解説', [
            if (value.explanation != null) Text(value.explanation!),
            if (value.limitations != null)
              EntryLine('研究の限界', value.limitations!),
          ]),
        if (value.claims.isNotEmpty)
          ReaderPanel('根拠と測定値', [
            for (final claim in value.claims) ...[
              EntryLine(claim.nature, claim.statement),
              for (final text in claim.values) Text(text, style: t.bodySmall),
              Text(
                claim.evidence.map((e) => value.citations[e]).join(' · '),
                style: t.bodySmall,
              ),
            ],
          ]),
        if (value.terms.isNotEmpty)
          ReaderPanel('用語', [
            for (final entry in value.terms) EntryLine(entry.$1, entry.$2),
          ]),
        if (value.media.isNotEmpty)
          ReaderPanel('写真の利用条件', [
            for (final photo in value.media) ...[
              EntryLine('サムネイル', _rights(photo.thumbnail.$1)),
              EntryLine('原版', _rights(photo.original.$1)),
              for (final credit in {
                ...photo.thumbnail.$3,
                ...photo.original.$3,
              })
                Text(credit),
              for (final (key, label) in const [
                ('owner', '権利者'),
                ('observatory', '観測機関'),
                ('instrument', '観測機器'),
                ('capturedOn', '撮影日'),
              ])
                if (photo.metadata[key] case final String field)
                  EntryLine(label, field),
              if (photo.thumbnail.$2 ?? photo.original.$2
                  case final String link)
                CopyLink(link),
            ],
          ]),
        ReaderPanel('出典', [
          for (final publisher in value.citations.values) Text(publisher),
          if (value.source != null) CopyLink(value.source!),
          for (final credit in value.credits) Text(credit, style: t.bodySmall),
        ]),
      ],
    );
  }

  String _rights(MediaState s) => switch (s) {
    MediaState.image => '公開許可あり · サンプルでは画像を取得しません',
    MediaState.link => '出典リンクのみ',
    MediaState.hidden => '確認できないため非表示',
  };
}

class ReaderPanel extends StatelessWidget {
  const ReaderPanel(this.heading, this.children, {super.key});
  final String heading;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
              header: true,
              child: Text(
                heading,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            const SizedBox(height: 7),
            for (final c in children)
              Padding(padding: const EdgeInsets.only(top: 5), child: c),
          ],
        ),
      ),
    ),
  );
}

class EntryLine extends StatelessWidget {
  const EntryLine(this.label, this.value, {super.key});
  final String label, value;
  @override
  Widget build(BuildContext context) => Text.rich(
    TextSpan(
      children: [
        TextSpan(
          text: '$label　',
          style: const TextStyle(fontWeight: FontWeight.bold, color: muted),
        ),
        TextSpan(text: value),
      ],
    ),
  );
}

class RelatedPage extends ConsumerWidget {
  const RelatedPage(this.objectId, {super.key});
  final String objectId;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Column(
    children: [
      const ReaderHeading('関連資料'),
      Expanded(
        child: ReaderList<CatalogEntry>(
          scrollKey: 'related-$objectId',
          idOf: (x) => x.key,
          load: (cursor) async =>
              (await ref
                      .read(repositoryProvider)
                      .feed(relatedTo: objectId, cursor: cursor))
                  .page,
          itemBuilder: (_, i) => ContentCard(i),
        ),
      ),
    ],
  );
}
