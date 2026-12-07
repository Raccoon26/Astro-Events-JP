import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'components.dart';
import 'data.dart';
import 'info_pages.dart';
import 'membership/board.dart';
import 'membership/client.dart';
import 'membership/profile.dart';
import 'membership/widgets.dart';
import 'models.dart';
import 'placements.dart';
import 'visuals.dart';

class EventsPage extends ConsumerStatefulWidget {
  const EventsPage({super.key});
  @override
  ConsumerState<EventsPage> createState() => _EventsPageState();
}

class _EventsPageState extends ConsumerState<EventsPage> with RestorationMixin {
  final _area = RestorableInt(0), _view = RestorableInt(1);
  final _category = RestorableString(''),
      _facility = RestorableString(''),
      _date = RestorableString('');
  @override
  String get restorationId => 'r05-events';
  @override
  void restoreState(RestorationBucket? oldBucket, bool initialRestore) {
    registerForRestoration(_area, 'area');
    registerForRestoration(_view, 'view');
    registerForRestoration(_category, 'category');
    registerForRestoration(_facility, 'facility');
    registerForRestoration(_date, 'date');
  }

  @override
  void dispose() {
    for (final value in [_area, _view, _category, _facility, _date]) {
      value.dispose();
    }
    super.dispose();
  }

  Future<String?> _choose(
    String title,
    Map<String, String> values,
    String selected,
  ) => showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    builder: (context) => SafeArea(
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: Text(title, style: Theme.of(context).textTheme.titleLarge),
          ),
          Expanded(
            child: ListView(
              children: [
                ListTile(
                  selected: selected.isEmpty,
                  title: const Text('すべて'),
                  onTap: () => Navigator.pop(context, ''),
                ),
                for (final value in values.entries)
                  ListTile(
                    selected: value.key == selected,
                    title: Text(value.value),
                    onTap: () => Navigator.pop(context, value.key),
                  ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
  Future<void> _selectDate() async {
    final anchor = tokyo(ref.read(repositoryProvider).now());
    final current = DateTime.tryParse(_date.value) ?? anchor;
    final d = await showDatePicker(
      context: context,
      initialDate: current,
      firstDate: DateTime(anchor.year - 1),
      lastDate: DateTime(anchor.year + 2),
      currentDate: anchor,
      confirmText: 'この日を表示',
      locale: const Locale('ja'),
    );
    if (mounted && d != null) {
      setState(() => _date.value = d.toIso8601String().substring(0, 10));
    }
  }

  @override
  Widget build(BuildContext context) {
    final signature =
        '${_area.value}:${_category.value}:${_facility.value}:${_date.value}';
    final placements = (
      surface: 'events',
      category: _category.value == 'vtuber' ? 'vtuber' : 'event',
      prefecture: _area.value == 0 ? null : _area.value,
    );
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 14, 0),
          child: SizedBox(
            width: double.infinity,
            child: SegmentedButton<int>(
              showSelectedIcon: false,
              segments: const [
                ButtonSegment(value: 0, label: Text('カレンダー')),
                ButtonSegment(value: 1, label: Text('リスト')),
                ButtonSegment(value: 2, label: Text('地図')),
              ],
              selected: {_view.value},
              onSelectionChanged: (v) => setState(() => _view.value = v.single),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 9, 14, 4),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Wrap(
              spacing: 6,
              runSpacing: 2,
              children: [
                _filter(
                  _area.value == 0 ? 'エリア' : prefectures[_area.value - 1],
                  () async {
                    final result = await _choose('都道府県', {
                      for (var i = 0; i < prefectures.length; i++)
                        '${i + 1}': prefectures[i],
                    }, _area.value == 0 ? '' : '${_area.value}');
                    if (mounted && result != null) {
                      setState(() => _area.value = int.tryParse(result) ?? 0);
                    }
                  },
                ),
                _filter(eventCategories[_category.value] ?? '種類', () async {
                  final v = await _choose(
                    'イベントの種類',
                    eventCategories,
                    _category.value,
                  );
                  if (mounted && v != null) setState(() => _category.value = v);
                }),
                _filter(facilityLabels[_facility.value] ?? '施設', () async {
                  final v = await _choose(
                    '施設の種類',
                    facilityLabels,
                    _facility.value,
                  );
                  if (mounted && v != null) setState(() => _facility.value = v);
                }),
                if (_date.value.isNotEmpty)
                  InputChip(
                    label: Text(_date.value),
                    onDeleted: () => setState(() => _date.value = ''),
                  ),
              ],
            ),
          ),
        ),
        if (_view.value == 0)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: OutlinedButton.icon(
              onPressed: _selectDate,
              icon: const Icon(Icons.calendar_month),
              label: Text(_date.value.isEmpty ? '日付を選択' : _date.value),
            ),
          ),
        if (_view.value == 2)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 4, 14, 8),
            child: RegionPreview(prefecture: _area.value),
          ),
        Expanded(
          child: ReaderList<EventEntry>(
            key: ValueKey(signature),
            scrollKey: 'events-$signature',
            header: Column(
              children: [
                PlacementSlot(placements, PlacementPosition.notice),
                PlacementSlot(placements, PlacementPosition.top),
              ],
            ),
            idOf: (e) => e.key,
            itemBuilder: (_, e) => EventCard(e),
            load: (cursor) => ref
                .read(repositoryProvider)
                .events(
                  prefecture: _area.value == 0 ? null : _area.value,
                  category: _category.value.isEmpty ? null : _category.value,
                  facility: _facility.value.isEmpty ? null : _facility.value,
                  date: _date.value.isEmpty ? null : _date.value,
                  cursor: cursor,
                ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: PlacementSlot(placements, PlacementPosition.bottom),
        ),
      ],
    );
  }

  Widget _filter(String text, VoidCallback onPressed) => OutlinedButton(
    style: OutlinedButton.styleFrom(
      minimumSize: const Size(48, 48),
      padding: const EdgeInsets.symmetric(horizontal: 10),
    ),
    onPressed: onPressed,
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [Text(text), const Icon(Icons.arrow_drop_down, size: 18)],
    ),
  );
}

class RegionPreview extends StatelessWidget {
  const RegionPreview({super.key, required this.prefecture});
  final int prefecture;
  @override
  Widget build(BuildContext context) => Card(
    clipBehavior: Clip.antiAlias,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          label: '日本の模式図。地図サービスには接続していません。',
          image: true,
          child: SizedBox(
            height: 72,
            child: CustomPaint(painter: _JapanSchematic(prefecture)),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
          child: Text(
            prefecture == 0
                ? '日本の模式図 · エリアを選択してください'
                : '日本の模式図 · ${prefectures[prefecture - 1]}',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
      ],
    ),
  );
}

class _JapanSchematic extends CustomPainter {
  const _JapanSchematic(this.prefecture);
  final int prefecture;
  @override
  void paint(Canvas canvas, Size size) {
    const points = [
      [
        Offset(.80, .13),
        Offset(.87, .06),
        Offset(.93, .15),
        Offset(.85, .28),
        Offset(.79, .20),
      ],
      [
        Offset(.82, .28),
        Offset(.84, .44),
        Offset(.77, .58),
        Offset(.64, .60),
        Offset(.56, .72),
        Offset(.42, .70),
        Offset(.40, .57),
        Offset(.56, .53),
        Offset(.64, .40),
        Offset(.73, .46),
        Offset(.77, .28),
      ],
      [Offset(.53, .75), Offset(.46, .87), Offset(.36, .79), Offset(.43, .73)],
      [
        Offset(.31, .58),
        Offset(.39, .73),
        Offset(.30, .88),
        Offset(.23, .83),
        Offset(.24, .66),
      ],
      [Offset(.15, .72), Offset(.19, .76), Offset(.15, .84), Offset(.10, .82)],
    ];
    final selected = switch (prefecture) {
      1 => 0,
      >= 36 && <= 39 => 2,
      >= 40 && <= 46 => 3,
      47 => 4,
      > 1 => 1,
      _ => -1,
    };
    for (var i = 0; i < points.length; i++) {
      final list = points[i];
      final path = Path()
        ..moveTo(list.first.dx * size.width, list.first.dy * size.height);
      for (final p in list.skip(1)) {
        path.lineTo(p.dx * size.width, p.dy * size.height);
      }
      path.close();
      canvas.drawPath(path, Paint()..color = i == selected ? gold : raised);
      canvas.drawPath(
        path,
        Paint()
          ..color = border
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1,
      );
    }
  }

  @override
  bool shouldRepaint(_JapanSchematic old) => old.prefecture != prefecture;
}

class EventDetailPage extends ConsumerWidget {
  const EventDetailPage(this.keyValue, {super.key});
  final String keyValue;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Column(
    children: [
      const ReaderHeading('開催情報', icon: Icons.event_outlined),
      Expanded(
        child: ref
            .watch(eventProvider(keyValue))
            .when(
              loading: () => const Center(
                child: CircularProgressIndicator(semanticsLabel: '開催情報を読み込み中'),
              ),
              error: (e, _) => Padding(
                padding: const EdgeInsets.all(14),
                child: Advisory(
                  problem(e),
                  retry: () => ref.invalidate(eventProvider(keyValue)),
                ),
              ),
              data: (item) => ListView(
                padding: const EdgeInsets.fromLTRB(14, 10, 14, 24),
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: const SizedBox(
                      height: 105,
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          SkyArt(seed: 3, hero: true),
                          Center(
                            child: Icon(
                              Icons.event_available_outlined,
                              color: gold,
                              size: 38,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    item.title,
                    style: Theme.of(context).textTheme.headlineMedium,
                  ),
                  Text(
                    'サンプル · ${eventCategories[item.category] ?? item.category}',
                    style: const TextStyle(color: gold),
                  ),
                  ReaderPanel('日程と場所', [
                    EntryLine(
                      '開催日',
                      item.start == null ? item.date : jst(item.start!),
                    ),
                    if (item.end != null) EntryLine('終了', jst(item.end!)),
                    if (item.prefecture != null)
                      EntryLine('都道府県', prefectures[item.prefecture! - 1]),
                    if (item.city != null) EntryLine('市区町村', item.city!),
                    if (item.venue != null) EntryLine('会場', item.venue!),
                    if (facilityLabels[item.facility]
                        case final String facility)
                      EntryLine('施設', facility),
                    EntryLine(
                      '開催状況',
                      const {
                            'scheduled': '開催予定',
                            'cancelled': '中止',
                            'postponed': '延期',
                          }[item.status] ??
                          '未確認',
                    ),
                  ]),
                  ReaderPanel('参加情報', [
                    EntryLine('予約', switch (item.reservation) {
                      true => '事前申込が必要',
                      false => '予約不要',
                      null => '未確認',
                    }),
                    EntryLine('参加費', item.fee ?? '未確認'),
                    if (item.deadline != null)
                      EntryLine('申込締切', jst(item.deadline!)),
                    EntryLine('確認日時', jst(item.checked)),
                    EntryLine('確認期限', jst(item.until)),
                    if (item.source != null) CopyLink(item.source!),
                  ]),
                  ReadingSave(
                    'event',
                    item.key,
                    attendance: item.status == 'scheduled',
                  ),
                ],
              ),
            ),
      ),
    ],
  );
}

class SearchPage extends ConsumerStatefulWidget {
  const SearchPage({super.key});
  @override
  ConsumerState<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends ConsumerState<SearchPage> with RestorationMixin {
  final _query = RestorableTextEditingController();
  @override
  String get restorationId => 'r05-search';
  @override
  void restoreState(RestorationBucket? oldBucket, bool initialRestore) =>
      registerForRestoration(_query, 'query');
  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  void _submit(String value) {
    final q = value.trim();
    if (q.isNotEmpty && q.length <= 160) {
      context.push(
        Uri(
          path: '/search/results',
          queryParameters: {'q': q, 'scope': 'information'},
        ).toString(),
      );
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(14),
    children: [
      const SectionTitle('天文情報・イベントを探す'),
      const SizedBox(height: 10),
      TextField(
        controller: _query.value,
        textInputAction: TextInputAction.search,
        onSubmitted: _submit,
        maxLength: 160,
        decoration: InputDecoration(
          labelText: 'キーワード・天体番号',
          hintText: 'アンドロメダ、M 31、観望会',
          prefixIcon: const Icon(Icons.search),
          suffixIcon: IconButton(
            tooltip: '検索する',
            icon: const Icon(Icons.arrow_forward),
            onPressed: () => _submit(_query.value.text),
          ),
        ),
      ),
      const SizedBox(height: 9),
      if (ref.watch(communityProvider) != null)
        OutlinedButton.icon(
          onPressed: () => context.push(
            Uri(
              path: '/search/community',
              queryParameters: {'q': _query.value.text.trim()},
            ).toString(),
          ),
          icon: const Icon(Icons.forum_outlined),
          label: const Text('コミュニティ・ユーザー写真を検索'),
        ),
      const SectionTitle('よく使う検索'),
      const SizedBox(height: 6),
      Wrap(
        spacing: 8,
        runSpacing: 6,
        children: [
          for (final example in const ['アンドロメダ', 'M 31', 'NGC 224', '観望会'])
            ActionChip(
              label: Text(example),
              onPressed: () {
                _query.value.text = example;
                _submit(example);
              },
            ),
        ],
      ),
    ],
  );
}

class SearchResultsPage extends ConsumerStatefulWidget {
  const SearchResultsPage(this.query, {super.key});
  final String query;
  @override
  ConsumerState<SearchResultsPage> createState() => _SearchResultsState();
}

class _SearchResultsState extends ConsumerState<SearchResultsPage>
    with RestorationMixin {
  final _mode = RestorableInt(0), _kind = RestorableString('');
  @override
  String get restorationId => 'r05-search-results';
  @override
  void restoreState(RestorationBucket? oldBucket, bool initialRestore) {
    registerForRestoration(_mode, 'mode');
    registerForRestoration(_kind, 'kind');
  }

  @override
  void dispose() {
    _mode.dispose();
    _kind.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.query.trim().isEmpty || widget.query.length > 160) {
      return const Advisory('検索語を入力してください');
    }
    return Column(
      children: [
        ReaderHeading('検索結果「${widget.query}」', icon: Icons.search),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: SizedBox(
            width: double.infinity,
            child: SegmentedButton<int>(
              showSelectedIcon: false,
              segments: const [
                ButtonSegment(value: 0, label: Text('天文情報')),
                ButtonSegment(value: 1, label: Text('イベント')),
              ],
              selected: {_mode.value},
              onSelectionChanged: (v) => setState(() => _mode.value = v.single),
            ),
          ),
        ),
        if (_mode.value == 0)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 6, 14, 0),
            child: DropdownButtonFormField<String>(
              initialValue: _kind.value,
              decoration: const InputDecoration(labelText: '情報の種類'),
              items: [
                const DropdownMenuItem(value: '', child: Text('すべて')),
                for (final kind in ContentKind.values)
                  DropdownMenuItem(value: kind.wire, child: Text(kind.label)),
              ],
              onChanged: (v) => setState(() => _kind.value = v ?? ''),
            ),
          ),
        Expanded(
          child: _mode.value == 0
              ? ReaderList<CatalogEntry>(
                  key: ValueKey('science-${_kind.value}-${widget.query}'),
                  scrollKey: 'science-results-${_kind.value}-${widget.query}',
                  idOf: (i) => i.key,
                  load: (cursor) async =>
                      (await ref
                              .read(repositoryProvider)
                              .feed(
                                query: widget.query,
                                kind: _kind.value.isEmpty
                                    ? null
                                    : ContentKind.parse(_kind.value),
                                cursor: cursor,
                              ))
                          .page,
                  itemBuilder: (_, item) => ContentCard(item),
                )
              : ReaderList<EventEntry>(
                  key: ValueKey('events-${widget.query}'),
                  scrollKey: 'event-results-${widget.query}',
                  idOf: (i) => i.key,
                  load: (cursor) => ref
                      .read(repositoryProvider)
                      .events(query: widget.query, cursor: cursor),
                  itemBuilder: (_, item) => EventCard(item),
                ),
        ),
      ],
    );
  }
}

class CommunityPage extends ConsumerStatefulWidget {
  const CommunityPage({super.key});
  @override
  ConsumerState<CommunityPage> createState() => _CommunityState();
}

class _CommunityState extends ConsumerState<CommunityPage>
    with RestorationMixin {
  final _selected = RestorableInt(0);
  @override
  String get restorationId => 'r05-community';
  @override
  void restoreState(RestorationBucket? oldBucket, bool initialRestore) =>
      registerForRestoration(_selected, 'inner-tab');
  @override
  void dispose() {
    _selected.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final chooser = SegmentedButton<int>(
      showSelectedIcon: false,
      segments: const [
        ButtonSegment(value: 0, label: Text('交流掲示板')),
        ButtonSegment(value: 1, label: Text('フォトギャラリー')),
      ],
      selected: {_selected.value},
      onSelectionChanged: (v) => setState(() => _selected.value = v.single),
    );
    if (ref.watch(communityProvider) != null) {
      return Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 0),
            child: chooser,
          ),
          Expanded(
            child: MembershipGate(
              builder: (client) => IndexedStack(
                index: _selected.value,
                children: [
                  CommunityBoard(
                    client,
                    gallery: false,
                    key: const ValueKey('board'),
                  ),
                  CommunityBoard(
                    client,
                    gallery: true,
                    key: const ValueKey('gallery'),
                  ),
                ],
              ),
            ),
          ),
        ],
      );
    }
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        chooser,
        ReaderPanel(_selected.value == 0 ? '星空の話題を共有' : '観察した空を共有', [
          const Text('会員登録・投稿・コメントはまだ利用できません。天文情報とイベントはゲストで閲覧できます。'),
          TextButton.icon(
            onPressed: () => context.go('/home'),
            icon: const Icon(Icons.home_outlined),
            label: const Text('ホームへ'),
          ),
        ]),
      ],
    );
  }
}

class ProfilePage extends StatelessWidget {
  const ProfilePage({super.key});
  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(14),
    children: [
      ReaderPanel('ゲストで利用中', [
        const Text('会員登録とログインは準備中です。個人情報の登録や写真のアップロードはありません。'),
      ]),
      ReaderPanel('閲覧できる情報', [
        ListTile(
          leading: const Icon(Icons.explore_outlined),
          title: const Text('天文情報'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => context.go('/home'),
        ),
        ListTile(
          leading: const Icon(Icons.event_outlined),
          title: const Text('全国のイベント'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => context.go('/events'),
        ),
        const EntryLine('表示言語', '日本語'),
        const EntryLine('時刻', '日本標準時（JST）'),
      ]),
    ],
  );
}
