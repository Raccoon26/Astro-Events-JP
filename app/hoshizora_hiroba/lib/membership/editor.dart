import 'dart:async';

import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../features/network.dart';
import '../features/photo_processing.dart';
import 'board.dart';
import 'client.dart';
import 'widgets.dart';

class PostEditor extends StatefulWidget {
  const PostEditor(this.client, {super.key, required this.gallery, this.post});
  final CommunityClient client;
  final bool gallery;
  final int? post;
  @override
  State<PostEditor> createState() => _PostEditorState();
}

class _PostEditorState extends State<PostEditor> {
  final _form = GlobalKey<FormState>();
  final _title = TextEditingController(),
      _body = TextEditingController(),
      _tags = TextEditingController();
  final _shoot = {
    for (final key in shotLabels.keys) key: TextEditingController(),
  };
  final _images = <ProcessedPhoto>[], _retained = <String>[];
  final _uploaded = <String, String>{};
  late String _requestKey = newRequestKey();
  String? _sentFingerprint;
  int? _revision;
  String _board = 'observation';
  bool _starting = true, _busy = false;
  Object? _error;
  double? _progress;
  TransferCancel? _cancel;
  final _picker = ImagePicker();

  String get _kind => widget.gallery ? 'gallery' : 'board';
  String get _draftKey => '$_kind.${widget.post ?? 'new'}';
  @override
  void initState() {
    super.initState();
    unawaited(_prepare());
  }

  @override
  void dispose() {
    _cancel?.cancel();
    for (final controller in [_title, _body, _tags, ..._shoot.values]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _prepare() async {
    try {
      final id = widget.post;
      final current = id == null
          ? null
          : await widget.client.read('/v1/posts/$id');
      final draft = await widget.client.draft(_draftKey);
      if (!mounted) return;
      if (current != null && current['member'] != widget.client.owner) {
        throw const ApiFailure(ApiIssue.forbidden);
      }
      _revision = current?['revision'] as int?;
      final usable = draft != null && draft['revision'] == _revision
          ? draft
          : current;
      _title.text = usable?['title'] as String? ?? '';
      _body.text = usable?['body'] as String? ?? '';
      _tags.text = (usable?['tags'] as List<dynamic>?)?.join('、') ?? '';
      _board = usable?['board'] as String? ?? 'observation';
      final info = usable?['shooting'] as RecordMap? ?? {};
      for (final entry in _shoot.entries) {
        entry.value.text = info[entry.key]?.toString() ?? '';
      }
      if (current != null) {
        _retained.addAll(
          records(current['photos']).map((v) => v['id'] as String),
        );
      }
      final key = draft?['key'];
      if (key is String && key.length >= 12) _requestKey = key;
      _sentFingerprint = draft?['fingerprint'] as String?;
      setState(() {
        _starting = false;
        _error = null;
      });
    } on Object catch (err) {
      if (mounted) {
        setState(() {
          _starting = false;
          _error = err;
        });
      }
    }
  }

  RecordMap _snapshot() {
    final shooting = <String, Object?>{};
    for (final entry in _shoot.entries) {
      final value = entry.value.text.trim();
      if (value.isEmpty) continue;
      shooting[entry.key] = switch (entry.key) {
        'frames' => int.tryParse(value) ?? value,
        'totalSeconds' || 'exposureSeconds' => double.tryParse(value) ?? value,
        _ => value,
      };
    }
    return {
      'kind': _kind,
      'board': _board,
      'title': _title.text.trim(),
      'body': _body.text.trim(),
      'tags': _tags.text
          .split(RegExp(r'[,、\n]+'))
          .map((value) => value.trim())
          .where((value) => value.isNotEmpty)
          .toList(),
      'shooting': shooting,
    };
  }

  Future<void> _saveDraft() {
    final snapshot = _snapshot();
    return widget.client.saveDraft(_draftKey, {
      ...snapshot,
      'revision': _revision,
      'key': _requestKey,
      'fingerprint': _sentFingerprint,
    });
  }

  Future<void> _pick() async {
    if (_busy || _images.length + _retained.length >= 4) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final picked = await _picker.pickImage(
        source: ImageSource.gallery,
        requestFullMetadata: false,
      );
      if (picked == null) return;
      final photo = await processPicked(picked, namespace: photoNamespace);
      if (mounted && !_images.any((x) => x.hash == photo.hash)) {
        _images.add(photo);
      }
    } on Object catch (err) {
      if (mounted) _error = err;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submit() async {
    if (_busy || !(_form.currentState?.validate() ?? false)) return;
    if (widget.gallery && _images.isEmpty && _retained.isEmpty) {
      setState(
        () => _error = const ApiFailure(
          ApiIssue.invalidResponse,
          reason: 'gallery_photo_required',
        ),
      );
      return;
    }
    setState(() {
      _busy = true;
      _progress = null;
      _error = null;
    });
    final id = widget.post, cancel = TransferCancel();
    _cancel = cancel;
    try {
      final fields = _snapshot();
      final fingerprint = fields.toString() + _images.map((p) => p.hash).join();
      if (_sentFingerprint != null && _sentFingerprint != fingerprint) {
        _requestKey = newRequestKey();
      }
      _sentFingerprint = fingerprint;
      await _saveDraft();
      final ids = [..._retained];
      for (final picture in _images) {
        final known = _uploaded[picture.hash];
        final asset =
            known ??
            await widget.client.upload(
              picture,
              widget.gallery ? 'gallery' : 'post',
              cancel: cancel,
              progress: (value) {
                if (mounted) setState(() => _progress = value);
              },
            );
        _uploaded[picture.hash] = asset;
        ids.add(asset);
      }
      await widget.client.write(
        id == null ? 'POST' : 'PATCH',
        id == null ? '/v1/posts' : '/v1/posts/$id',
        body: {...fields, 'photos': ids},
        key: id == null ? _requestKey : null,
        revision: _revision,
      );
      await widget.client.saveDraft(_draftKey, {});
      widget.client.invalidateContent();
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('保存しました。')));
        if (context.canPop()) {
          context.pop();
        } else {
          context.go('/community');
        }
      }
    } on Object catch (err) {
      if (mounted) setState(() => _error = err);
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _progress = null;
          _cancel = null;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_starting) return const Center(child: CircularProgressIndicator());
    if (widget.post != null && _revision == null) {
      return MemberError(
        _error ?? StateError('missing revision'),
        retry: _prepare,
      );
    }
    return Theme(
      data: ThemeData(
        fontFamily: Theme.of(context).textTheme.bodyMedium?.fontFamily,
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xff1c3357),
          brightness: Brightness.light,
        ),
        useMaterial3: true,
      ),
      child: Material(
        color: const Color(0xfffbfbff),
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
            children: [
              Row(
                children: [
                  BackButton(color: const Color(0xff192740)),
                  Expanded(
                    child: Text(
                      widget.gallery ? '天体写真を投稿' : '掲示板へ投稿',
                      style: const TextStyle(
                        color: Color(0xff192740),
                        fontSize: 21,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
              if (_progress != null) LinearProgressIndicator(value: _progress),
              if (!widget.gallery)
                DropdownButtonFormField<String>(
                  initialValue: _board,
                  decoration: const InputDecoration(labelText: 'カテゴリ'),
                  items: [
                    for (final entry in boards.entries)
                      DropdownMenuItem(
                        value: entry.key,
                        child: Text(entry.value),
                      ),
                  ],
                  onChanged: _busy
                      ? null
                      : (value) => setState(() => _board = value ?? _board),
                ),
              TextFormField(
                controller: _title,
                maxLength: 100,
                enabled: !_busy,
                decoration: const InputDecoration(labelText: 'タイトル'),
                validator: (value) => value == null || value.trim().isEmpty
                    ? 'タイトルを入力してください。'
                    : null,
              ),
              TextFormField(
                controller: _body,
                minLines: 3,
                maxLines: 8,
                maxLength: 3000,
                enabled: !_busy,
                decoration: InputDecoration(
                  labelText: widget.gallery ? '説明（任意）' : '本文',
                ),
                validator: (value) =>
                    !widget.gallery && (value == null || value.trim().isEmpty)
                    ? '本文を入力してください。'
                    : null,
              ),
              TextFormField(
                controller: _tags,
                maxLength: 200,
                enabled: !_busy,
                decoration: const InputDecoration(labelText: 'タグ（、で区切る）'),
                validator: (value) {
                  final tags = (value ?? '')
                      .split(RegExp(r'[,、\n]+'))
                      .where((part) => part.trim().isNotEmpty)
                      .toList();
                  return tags.length > 8 ||
                          tags.any((tag) => tag.trim().length > 24)
                      ? 'タグは8個まで、各24文字以内です。'
                      : null;
                },
              ),
              Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(
                  onPressed: _busy || _images.length + _retained.length >= 4
                      ? null
                      : _pick,
                  icon: const Icon(Icons.add_photo_alternate_outlined),
                  label: Text('写真を追加（${_images.length + _retained.length}/4）'),
                ),
              ),
              if (widget.gallery)
                const Text(
                  '写真は必須です。EXIF・位置情報は取り除きます。',
                  style: TextStyle(color: Color(0xff283750)),
                ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final id in _retained)
                    _preview(
                      PhotoFrame(widget.client, id),
                      () => setState(() => _retained.remove(id)),
                    ),
                  for (final image in _images)
                    _preview(
                      Image.memory(image.thumb, fit: BoxFit.cover),
                      () => setState(() => _images.remove(image)),
                    ),
                ],
              ),
              if (widget.gallery)
                ExpansionTile(
                  title: const Text('撮影情報（任意）'),
                  children: [
                    for (final entry in _shoot.entries)
                      TextFormField(
                        controller: entry.value,
                        maxLength: 140,
                        enabled: !_busy,
                        keyboardType:
                            const {
                              'totalSeconds',
                              'exposureSeconds',
                              'frames',
                            }.contains(entry.key)
                            ? const TextInputType.numberWithOptions(
                                decimal: true,
                              )
                            : TextInputType.text,
                        decoration: InputDecoration(
                          labelText: shotLabels[entry.key],
                          hintText: entry.key == 'date' ? 'YYYY-MM-DD' : null,
                        ),
                      ),
                  ],
                ),
              if (_error != null) MemberError(_error!),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () => perform(
                            context,
                            _saveDraft,
                            notice: '端末に下書きを保存しました。',
                          ),
                    child: const Text('下書きを保存'),
                  ),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: Text(_busy ? '処理中…' : '保存する'),
                  ),
                  if (_cancel != null)
                    TextButton(
                      onPressed: _cancel!.cancel,
                      child: const Text('アップロードを中止'),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _preview(Widget image, VoidCallback remove) => SizedBox(
    width: 96,
    height: 90,
    child: Stack(
      fit: StackFit.expand,
      children: [
        ClipRRect(borderRadius: BorderRadius.circular(6), child: image),
        Positioned(
          right: 0,
          top: 0,
          child: IconButton.filledTonal(
            tooltip: '写真を外す',
            icon: const Icon(Icons.close),
            onPressed: _busy ? null : remove,
          ),
        ),
      ],
    ),
  );
}
