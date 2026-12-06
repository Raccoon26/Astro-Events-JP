import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'client.dart';

class MembershipGate extends ConsumerWidget {
  const MembershipGate({super.key, required this.builder, this.fallback});
  final Widget Function(CommunityClient) builder;
  final Widget? fallback;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final client = ref.watch(communityProvider);
    if (client == null) {
      return fallback ?? const Center(child: Text('公開情報はゲストでも閲覧できます。'));
    }
    return ListenableBuilder(
      listenable: client,
      builder: (context, _) {
        if (client.restoring) {
          return const Center(child: CircularProgressIndicator());
        }
        if (client.consented) {
          return KeyedSubtree(
            key: ValueKey(client.owner),
            child: builder(client),
          );
        }
        return Center(
          child: Padding(
            padding: const EdgeInsets.all(22),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.lock_outline, size: 38),
                const SizedBox(height: 12),
                Text(
                  client.owner == null
                      ? 'コミュニティを利用するにはログインしてください。'
                      : '利用規約とプライバシーについて確認してください。',
                  textAlign: TextAlign.center,
                ),
                if (client.restoreIssue != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    communityError(client.restoreIssue),
                    textAlign: TextAlign.center,
                  ),
                ],
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () => context.go('/profile'),
                  child: Text(client.owner == null ? 'マイページへ' : '同意画面へ'),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class MemberError extends StatelessWidget {
  const MemberError(this.error, {super.key, this.retry});
  final Object error;
  final VoidCallback? retry;
  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        children: [
          Text(communityError(error)),
          if (retry != null)
            TextButton(onPressed: retry, child: const Text('再試行')),
        ],
      ),
    ),
  );
}

class PhotoFrame extends StatefulWidget {
  const PhotoFrame(
    this.client,
    this.id, {
    super.key,
    this.full = false,
    this.fit = BoxFit.cover,
  });
  final CommunityClient client;
  final String id;
  final bool full;
  final BoxFit fit;
  @override
  State<PhotoFrame> createState() => _PhotoFrameState();
}

class _PhotoFrameState extends State<PhotoFrame> {
  late Future<Uint8List> _load;
  @override
  void initState() {
    super.initState();
    _start();
  }

  void _start() => _load = widget.client.photo(widget.id, full: widget.full);
  @override
  void didUpdateWidget(PhotoFrame old) {
    super.didUpdateWidget(old);
    if (old.id != widget.id ||
        old.full != widget.full ||
        old.client != widget.client) {
      _start();
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Uint8List>(
    future: _load,
    builder: (context, state) {
      if (state.connectionState != ConnectionState.done) {
        return const Center(child: CircularProgressIndicator());
      }
      final data = state.data;
      if (state.hasError || data == null) {
        return IconButton(
          tooltip: '写真を再確認',
          icon: const Icon(Icons.broken_image_outlined),
          onPressed: () => setState(_start),
        );
      }
      return Image.memory(
        data,
        fit: widget.fit,
        gaplessPlayback: false,
        cacheWidth: widget.full ? null : 400,
        semanticLabel: 'メンバーが投稿した天体写真',
      );
    },
  );
}

typedef PageFetcher = Future<RecordMap> Function(String? cursor);
typedef ItemBuilder = Widget Function(BuildContext context, RecordMap item);

class MemberPaged extends StatefulWidget {
  const MemberPaged({
    super.key,
    required this.fetch,
    required this.itemBuilder,
    this.header = const [],
    this.empty = '表示できる項目がありません。',
    this.storeId,
  });
  final PageFetcher fetch;
  final ItemBuilder itemBuilder;
  final List<Widget> header;
  final String empty;
  final String? storeId;
  @override
  State<MemberPaged> createState() => _MemberPagedState();
}

class _MemberPagedState extends State<MemberPaged> {
  final _items = <RecordMap>[];
  String? _cursor;
  bool _pending = true;
  Object? _error;
  int _epoch = 0;
  @override
  void initState() {
    super.initState();
    _request();
  }

  Future<void> _request({bool reset = false}) async {
    final generation = ++_epoch;
    if (reset && mounted) {
      setState(() {
        _items.clear();
        _cursor = null;
        _pending = true;
        _error = null;
      });
    }
    try {
      final reply = await widget.fetch(_cursor);
      final values = records(reply['items']);
      if (!mounted || generation != _epoch) return;
      setState(() {
        final seen = _items.map((v) => v['id'] ?? v['target']).toSet();
        _items.addAll(values.where((v) => seen.add(v['id'] ?? v['target'])));
        final value = reply['next']?.toString();
        _cursor = _cursor == value ? null : value;
        _error = null;
        _pending = false;
      });
    } on Object catch (err) {
      if (mounted && generation == _epoch) {
        setState(() {
          _error = err;
          _pending = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: () => _request(reset: true),
    child: CustomScrollView(
      key: widget.storeId == null ? null : PageStorageKey(widget.storeId),
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverList.list(children: widget.header),
        if (_items.isNotEmpty)
          SliverList.builder(
            itemCount: _items.length,
            itemBuilder: (context, index) =>
                widget.itemBuilder(context, _items[index]),
          ),
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: _pending
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                ? MemberError(
                    _error!,
                    retry: () {
                      setState(() {
                        _pending = true;
                      });
                      _request();
                    },
                  )
                : _cursor != null
                ? Center(
                    child: OutlinedButton(
                      child: const Text('もっと見る'),
                      onPressed: () {
                        setState(() {
                          _pending = true;
                        });
                        _request();
                      },
                    ),
                  )
                : _items.isEmpty
                ? Center(child: Text(widget.empty))
                : const SizedBox.shrink(),
          ),
        ),
      ],
    ),
  );
}

Future<bool> confirmAction(
  BuildContext context,
  String title,
  String explanation,
) async =>
    await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: Text(explanation),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('確認する'),
          ),
        ],
      ),
    ) ??
    false;

Future<void> reportItem(
  BuildContext context,
  CommunityClient client,
  String kind,
  Object id,
) async {
  final reason = await showDialog<String>(
    context: context,
    builder: (context) => SimpleDialog(
      title: const Text('報告理由を選択'),
      children: [
        for (final entry in const {
          'spam': 'スパムや宣伝',
          'harassment': '嫌がらせ・不適切な内容',
          'copyright': '著作権の侵害',
          'privacy': '個人情報の侵害',
          'other': 'その他',
        }.entries)
          SimpleDialogOption(
            onPressed: () => Navigator.pop(context, entry.key),
            child: Text(entry.value),
          ),
      ],
    ),
  );
  if (reason == null || !context.mounted) return;
  await perform(
    context,
    () => client.write(
      'POST',
      '/v1/reports',
      body: {'kind': kind, 'target': id.toString(), 'reason': reason},
    ),
    notice: '報告を受け付けました。',
  );
}

Future<bool> perform<T>(
  BuildContext context,
  Future<T> Function() operation, {
  String? notice,
}) async {
  try {
    await operation();
    if (context.mounted && notice != null) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(notice)));
    }
    return true;
  } on Object catch (err) {
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(communityError(err))));
    }
    return false;
  }
}
