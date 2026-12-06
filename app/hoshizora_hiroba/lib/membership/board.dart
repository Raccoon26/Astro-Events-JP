import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../visuals.dart';
import 'client.dart';
import 'widgets.dart';

const boards = {
  'question': '質問・相談',
  'observation': '観測報告',
  'equipment': '機材',
  'chat': '雑談',
};
String topic(RecordMap item) =>
    item['kind'] == 'gallery' ? 'フォトギャラリー' : boards[item['board']] ?? '交流掲示板';

class CommunityBoard extends StatefulWidget {
  const CommunityBoard(this.client, {super.key, required this.gallery});
  final CommunityClient client;
  final bool gallery;
  @override
  State<CommunityBoard> createState() => _CommunityBoardState();
}

class _CommunityBoardState extends State<CommunityBoard> {
  String? board;
  bool popular = false;
  String? query;
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kind = widget.gallery ? 'gallery' : 'board';
    return ListenableBuilder(
      listenable: widget.client,
      builder: (context, _) => MemberPaged(
        key: ValueKey((
          kind,
          board,
          popular,
          query,
          widget.client.dataRevision,
        )),
        storeId: 'r06-feed-$kind-$board-$popular-$query',
        fetch: (cursor) => widget.client.posts(
          kind: kind,
          board: widget.gallery ? null : board,
          cursor: cursor,
          popular: popular,
          query: query,
        ),
        header: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 14, 14, 8),
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (widget.gallery) ...[
                  ChoiceChip(
                    label: const Text('新着'),
                    labelStyle: Theme.of(context).textTheme.labelLarge,
                    selected: !popular,
                    onSelected: (_) => setState(() => popular = false),
                  ),
                  ChoiceChip(
                    label: const Text('人気'),
                    labelStyle: Theme.of(context).textTheme.labelLarge,
                    selected: popular,
                    onSelected: (_) => setState(() => popular = true),
                  ),
                ] else ...[
                  ChoiceChip(
                    label: const Text('新着'),
                    labelStyle: Theme.of(context).textTheme.labelLarge,
                    selected: board == null,
                    onSelected: (_) => setState(() => board = null),
                  ),
                  for (final entry in boards.entries)
                    ChoiceChip(
                      label: Text(entry.value),
                      labelStyle: Theme.of(context).textTheme.labelLarge,
                      selected: board == entry.key,
                      onSelected: (_) => setState(() => board = entry.key),
                    ),
                ],
                FilledButton.icon(
                  onPressed: () =>
                      context.push('/community/compose?kind=$kind'),
                  icon: Icon(
                    widget.gallery
                        ? Icons.add_a_photo_outlined
                        : Icons.edit_outlined,
                  ),
                  label: Text(widget.gallery ? '写真を投稿' : '投稿する'),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: TextField(
              controller: _search,
              maxLength: 100,
              onSubmitted: (value) => setState(() => query = value.trim()),
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                labelText: widget.gallery ? '天体名・カタログ番号で検索' : '掲示板を検索',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  tooltip: '検索する',
                  icon: const Icon(Icons.arrow_forward),
                  onPressed: () => setState(() => query = _search.text.trim()),
                ),
              ),
            ),
          ),
        ],
        itemBuilder: (context, item) => PostTile(widget.client, item),
      ),
    );
  }
}

class PostTile extends StatelessWidget {
  const PostTile(this.client, this.item, {super.key});
  final CommunityClient client;
  final RecordMap item;
  @override
  Widget build(BuildContext context) {
    final photos = records(item['photos']);
    final photo = photos.isEmpty ? null : photos.first['id'] as String?;
    final gallery = item['kind'] == 'gallery';
    return Card(
      margin: const EdgeInsets.fromLTRB(14, 5, 14, 7),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => context.push('/community/posts/${item['id']}'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (photo != null)
              ClipRRect(
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(16),
                ),
                child: AspectRatio(
                  aspectRatio: gallery ? 1.6 : 2.8,
                  child: PhotoFrame(client, photo),
                ),
              ),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    topic(item),
                    style: const TextStyle(
                      color: gold,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    '${item['title']}',
                    style: Theme.of(context).textTheme.titleMedium,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  if ((item['body'] as String).isNotEmpty)
                    Text(
                      item['body'] as String,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  const SizedBox(height: 8),
                  Text('${item['author']}　♡ ${item['score']}'),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class ThreadPage extends StatefulWidget {
  const ThreadPage(this.client, this.id, {super.key});
  final CommunityClient client;
  final int id;
  @override
  State<ThreadPage> createState() => _ThreadPageState();
}

class _ThreadPageState extends State<ThreadPage> {
  late Future<RecordMap> _post;
  final _commentsKey = ValueNotifier(0);
  @override
  void initState() {
    super.initState();
    _post = widget.client.read(_path);
  }

  @override
  void dispose() {
    _commentsKey.dispose();
    super.dispose();
  }

  String get _path => '/v1/posts/${widget.id}';
  void _refresh() {
    if (!mounted) return;
    setState(() => _post = widget.client.read(_path));
    _commentsKey.value++;
  }

  Future<void> update(String action, bool enable) async {
    if (await perform(
      context,
      () => widget.client.write(enable ? 'PUT' : 'DELETE', '$_path/$action'),
    )) {
      widget.client.invalidateContent();
      _refresh();
    }
  }

  Future<void> _comment({int? parent, RecordMap? edit}) async {
    final key = newRequestKey();
    final done = await showDialog<bool>(
      context: context,
      builder: (context) => CommentEditor(
        initial: edit?['body']?.toString() ?? '',
        save: (value) async {
          await widget.client.write(
            edit == null ? 'POST' : 'PATCH',
            edit == null ? '$_path/comments' : '$_path/comments/${edit['id']}',
            body: {'body': value, 'parent': ?parent},
            key: edit == null ? key : null,
            revision: edit?['revision'] as int?,
          );
        },
      ),
    );
    if (done == true) _refresh();
  }

  Future<void> _remove(String path, int revision, {bool post = false}) async {
    if (!await confirmAction(context, '削除しますか？', 'この内容は一覧や検索に表示されなくなります。') ||
        !mounted) {
      return;
    }
    if (await perform(
      context,
      () => widget.client.write('DELETE', path, revision: revision),
    )) {
      widget.client.invalidateContent();
      if (post && mounted) {
        context.pop();
      } else {
        _refresh();
      }
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<RecordMap>(
    future: _post,
    builder: (context, state) {
      if (state.connectionState != ConnectionState.done) {
        return const Center(child: CircularProgressIndicator());
      }
      final item = state.data;
      if (item == null) {
        return MemberError(
          state.error ?? StateError('missing post'),
          retry: _refresh,
        );
      }
      final photos = records(item['photos']);
      final owner = item['member'] == widget.client.owner;
      final gallery = item['kind'] == 'gallery';
      final info = item['shooting'] as RecordMap;
      return ValueListenableBuilder<int>(
        valueListenable: _commentsKey,
        builder: (context, version, _) => MemberPaged(
          key: ValueKey(version),
          storeId: 'r06-thread-${widget.id}',
          header: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 6, 14, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  BackButton(
                    onPressed: () => context.canPop()
                        ? context.pop()
                        : context.go('/community'),
                  ),
                  Text(topic(item), style: const TextStyle(color: gold)),
                  Text(
                    '${item['title']}',
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  TextButton.icon(
                    icon: const Icon(Icons.person_outline),
                    label: Text('${item['author']}'),
                    onPressed: () =>
                        context.push('/community/member/${item['member']}'),
                  ),
                  Text('${item['body']}'),
                  if (photos.isNotEmpty) const SizedBox(height: 10),
                  for (final photo in photos)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: AspectRatio(
                        aspectRatio:
                            ((photo['width'] as num) / (photo['height'] as num))
                                .clamp(0.65, 3.3)
                                .toDouble(),
                        child: InkWell(
                          onTap: () => showDialog<void>(
                            context: context,
                            builder: (context) => Dialog.fullscreen(
                              child: SafeArea(
                                child: Column(
                                  children: [
                                    Align(
                                      alignment: Alignment.centerRight,
                                      child: CloseButton(
                                        onPressed: () => Navigator.pop(context),
                                      ),
                                    ),
                                    Expanded(
                                      child: InteractiveViewer(
                                        minScale: 1,
                                        maxScale: 5,
                                        child: Center(
                                          child: PhotoFrame(
                                            widget.client,
                                            photo['id'] as String,
                                            full: true,
                                            fit: BoxFit.contain,
                                          ),
                                        ),
                                      ),
                                    ),
                                    Padding(
                                      padding: const EdgeInsets.all(12),
                                      child: Text(
                                        '${photo['width']} × ${photo['height']} px',
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          child: PhotoFrame(
                            widget.client,
                            photo['id'] as String,
                          ),
                        ),
                      ),
                    ),
                  if (info.isNotEmpty) ...[
                    const Divider(),
                    const Text('撮影情報'),
                    for (final key in shotLabels.keys)
                      if (info[key] != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text('${shotLabels[key]}　${info[key]}'),
                        ),
                    if (info['catalog'] != null)
                      TextButton.icon(
                        icon: const Icon(Icons.search),
                        label: const Text('天体図鑑で探す'),
                        onPressed: () => context.push(
                          Uri(
                            path: '/search/results',
                            queryParameters: {'q': '${info['catalog']}'},
                          ).toString(),
                        ),
                      ),
                  ],
                  Wrap(
                    spacing: 8,
                    runSpacing: 5,
                    children: [
                      for (final tag in item['tags'] as List<dynamic>)
                        Chip(label: Text('$tag')),
                    ],
                  ),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      OutlinedButton.icon(
                        onPressed: () => update('like', item['liked'] != true),
                        icon: Icon(
                          item['liked'] == true
                              ? Icons.favorite
                              : Icons.favorite_border,
                        ),
                        label: Text('いいね ${item['score']}'),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => update('save', item['saved'] != true),
                        icon: Icon(
                          item['saved'] == true
                              ? Icons.bookmark
                              : Icons.bookmark_border,
                        ),
                        label: Text(item['saved'] == true ? '保存済み' : '保存する'),
                      ),
                      if (owner) ...[
                        TextButton(
                          onPressed: () async {
                            await context.push(
                              '/community/compose?kind=${item['kind']}&id=${item['id']}',
                            );
                            _refresh();
                          },
                          child: const Text('編集'),
                        ),
                        TextButton(
                          onPressed: () => _remove(
                            _path,
                            item['revision'] as int,
                            post: true,
                          ),
                          child: const Text('削除'),
                        ),
                      ] else
                        TextButton(
                          onPressed: () => reportItem(
                            context,
                            widget.client,
                            gallery ? 'gallery' : 'post',
                            item['id']!,
                          ),
                          child: const Text('報告'),
                        ),
                    ],
                  ),
                  const Divider(),
                  Text('コメント', style: Theme.of(context).textTheme.titleMedium),
                  TextButton.icon(
                    onPressed: () => _comment(),
                    icon: const Icon(Icons.add_comment_outlined),
                    label: const Text('コメントを書く'),
                  ),
                ],
              ),
            ),
          ],
          empty: 'まだコメントはありません。',
          fetch: (cursor) =>
              widget.client.read('$_path/comments', query: {'after': ?cursor}),
          itemBuilder: (context, row) => Padding(
            padding: EdgeInsets.fromLTRB(
              row['parent'] == null ? 14 : 33,
              3,
              14,
              3,
            ),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    TextButton(
                      onPressed: () =>
                          context.push('/community/member/${row['member']}'),
                      child: Text('${row['author']}'),
                    ),
                    if (row['parent'] != null)
                      const Text('↳ 返信', style: TextStyle(color: gold)),
                    Text('${row['body']}'),
                    Wrap(
                      children: [
                        if (row['parent'] == null)
                          TextButton(
                            onPressed: () => _comment(parent: row['id'] as int),
                            child: const Text('返信'),
                          ),
                        if (row['member'] == widget.client.owner) ...[
                          TextButton(
                            onPressed: () => _comment(edit: row),
                            child: const Text('編集'),
                          ),
                          TextButton(
                            onPressed: () => _remove(
                              '$_path/comments/${row['id']}',
                              row['revision'] as int,
                            ),
                            child: const Text('削除'),
                          ),
                        ] else
                          TextButton(
                            onPressed: () => reportItem(
                              context,
                              widget.client,
                              'comment',
                              row['id']!,
                            ),
                            child: const Text('報告'),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    },
  );
}

class CommentEditor extends StatefulWidget {
  const CommentEditor({super.key, required this.initial, required this.save});
  final String initial;
  final Future<void> Function(String) save;
  @override
  State<CommentEditor> createState() => _CommentEditorState();
}

class _CommentEditorState extends State<CommentEditor> {
  late final _body = TextEditingController(text: widget.initial);
  bool _busy = false;
  Object? _error;
  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_busy || _body.text.trim().isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.save(_body.text);
      if (mounted) Navigator.pop(context, true);
    } on Object catch (err) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = err;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('コメント'),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: _body,
            maxLength: 1400,
            minLines: 2,
            maxLines: 6,
            enabled: !_busy,
            decoration: const InputDecoration(labelText: '本文'),
          ),
          if (_error != null) MemberError(_error!),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: _busy ? null : () => Navigator.pop(context, false),
        child: const Text('キャンセル'),
      ),
      FilledButton(
        onPressed: _busy ? null : _send,
        child: Text(_busy ? '送信中…' : '送信'),
      ),
    ],
  );
}

const shotLabels = {
  'object': '天体名',
  'catalog': 'カタログ番号',
  'telescope': '望遠鏡',
  'camera': 'カメラ',
  'totalSeconds': '総露光時間（秒）',
  'exposureSeconds': '1枚あたりの露光（秒）',
  'frames': '枚数',
  'date': '撮影日',
  'processing': '画像処理',
};
