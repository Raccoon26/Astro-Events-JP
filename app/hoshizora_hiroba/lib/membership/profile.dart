import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../features/photo_processing.dart';
import '../info_pages.dart' show ReaderPanel;
import 'board.dart';
import 'client.dart';
import 'widgets.dart';

class AccountPage extends ConsumerWidget {
  const AccountPage({super.key, required this.fallback});
  final Widget fallback;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final client = ref.watch(communityProvider);
    if (client == null) return fallback;
    return ListenableBuilder(
      listenable: client,
      builder: (context, _) {
        if (client.restoring) {
          return const Center(child: CircularProgressIndicator());
        }
        if (client.me == null) {
          return AuthForm(client, key: ValueKey(client.owner));
        }
        if (!client.consented) return ConsentPanel(client);
        return _AccountHome(client);
      },
    );
  }
}

class AuthForm extends StatefulWidget {
  const AuthForm(this.client, {super.key});
  final CommunityClient client;
  @override
  State<AuthForm> createState() => _AuthFormState();
}

class _AuthFormState extends State<AuthForm> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController(),
      _password = TextEditingController(),
      _code = TextEditingController();
  String _mode = 'login';
  bool _busy = false;
  String? _feedback;
  Object? _error;
  @override
  void dispose() {
    for (final field in [_email, _password, _code]) {
      field.dispose();
    }
    super.dispose();
  }

  void _select(String mode) => setState(() {
    _mode = mode;
    _error = null;
    _feedback = null;
    _password.clear();
    _code.clear();
  });

  Future<void> _submit() async {
    if (_busy || !(_form.currentState?.validate() ?? false)) return;
    setState(() {
      _busy = true;
      _error = null;
      _feedback = null;
    });
    final email = _email.text.trim().toLowerCase(), password = _password.text;
    try {
      switch (_mode) {
        case 'register':
          final tokens = await widget.client.auth.register(email, password);
          await widget.client.auth.requestVerification(tokens.idToken);
          if (mounted) {
            _select('verify');
            _feedback = '確認コードをローカル試験用の受信箱で確認してください。';
          }
        case 'verify':
          await widget.client.auth.verifyEmail(_code.text.trim());
          if (mounted) {
            _select('login');
            _feedback = 'メールを確認しました。ログインしてください。';
          }
        case 'reset':
          await widget.client.auth.requestPasswordReset(email);
          if (mounted) {
            _select('new');
            _feedback = '再設定コードをローカル試験用の受信箱で確認してください。';
          }
        case 'new':
          await widget.client.auth.resetPassword(_code.text.trim(), password);
          if (mounted) {
            _select('login');
            _feedback = '再設定しました。新しいパスワードでログインしてください。';
          }
        default:
          await widget.client.signIn(email, password);
          if (mounted) _password.clear();
      }
    } on Object catch (err) {
      if (mounted) _error = err;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final label = switch (_mode) {
      'register' => '会員登録',
      'verify' => 'メールアドレスの確認',
      'reset' => '再設定コードを発行',
      'new' => 'パスワードを再設定',
      _ => 'ログイン',
    };
    return Form(
      key: _form,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          ReaderPanel(label, [
            const Text('隔離試験モード・example.invalid のテストアカウント専用'),
            if (_mode != 'new' && _mode != 'verify')
              TextFormField(
                controller: _email,
                enabled: !_busy,
                maxLength: 80,
                keyboardType: TextInputType.emailAddress,
                autocorrect: false,
                decoration: const InputDecoration(labelText: 'メールアドレス'),
                validator: (value) =>
                    RegExp(
                      r'^[A-Za-z0-9][A-Za-z0-9._+-]{0,62}@example\.invalid$',
                    ).hasMatch(value?.trim() ?? '')
                    ? null
                    : '試験用メールアドレスを入力してください。',
              ),
            if (_mode != 'verify' && _mode != 'reset')
              TextFormField(
                controller: _password,
                enabled: !_busy,
                maxLength: 128,
                autocorrect: false,
                enableSuggestions: false,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'パスワード'),
                validator: (value) =>
                    (value?.length ?? 0) < 8 ? '8文字以上入力してください。' : null,
              ),
            if (_mode == 'verify' || _mode == 'new')
              TextFormField(
                controller: _code,
                enabled: !_busy,
                maxLength: 256,
                autocorrect: false,
                enableSuggestions: false,
                decoration: const InputDecoration(labelText: '確認コード'),
                validator: (value) => value == null || value.trim().isEmpty
                    ? 'コードを入力してください。'
                    : null,
              ),
            if (_feedback != null)
              Semantics(liveRegion: true, child: Text(_feedback!)),
            if (_error != null) MemberError(_error!),
            FilledButton(
              onPressed: _busy ? null : _submit,
              child: Text(_busy ? '処理中…' : label),
            ),
            Wrap(
              children: [
                if (_mode != 'login')
                  TextButton(
                    onPressed: _busy ? null : () => _select('login'),
                    child: const Text('ログインへ'),
                  ),
                if (_mode == 'login') ...[
                  TextButton(
                    onPressed: _busy ? null : () => _select('register'),
                    child: const Text('新規登録'),
                  ),
                  TextButton(
                    onPressed: _busy ? null : () => _select('verify'),
                    child: const Text('確認コードを入力'),
                  ),
                  TextButton(
                    onPressed: _busy ? null : () => _select('reset'),
                    child: const Text('パスワードを忘れた'),
                  ),
                ],
              ],
            ),
          ]),
          const ReaderPanel('外部アカウント', [
            ListTile(
              enabled: false,
              leading: Icon(Icons.apple),
              title: Text('Appleでログイン'),
              subtitle: Text('現在は利用できません'),
            ),
            ListTile(
              enabled: false,
              leading: Icon(Icons.g_mobiledata),
              title: Text('Googleでログイン'),
              subtitle: Text('現在は利用できません'),
            ),
          ]),
          TextButton(
            onPressed: () => context.go('/home'),
            child: const Text('ゲストとして天文情報を見る'),
          ),
        ],
      ),
    );
  }
}

class ConsentPanel extends StatefulWidget {
  const ConsentPanel(this.client, {super.key});
  final CommunityClient client;
  @override
  State<ConsentPanel> createState() => _ConsentPanelState();
}

class _ConsentPanelState extends State<ConsentPanel> {
  bool terms = false, privacy = false, busy = false;
  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(14),
    children: [
      ReaderPanel('利用規約とプライバシー', [
        const Text('隔離試験用の規約です。実在の個人情報や第三者の写真は登録しないでください。'),
        const Text('メールは認証にだけ使い、他の会員には表示しません。任意の撮影情報を除き、位置情報や画像のEXIFは公開しません。'),
        CheckboxListTile(
          value: terms,
          onChanged: busy ? null : (v) => setState(() => terms = v ?? false),
          title: const Text('試験用の利用規約に同意する'),
        ),
        CheckboxListTile(
          value: privacy,
          onChanged: busy ? null : (v) => setState(() => privacy = v ?? false),
          title: const Text('個人情報の取扱いを確認した'),
        ),
        FilledButton(
          onPressed: !terms || !privacy || busy
              ? null
              : () async {
                  setState(() => busy = true);
                  await perform(context, widget.client.consent);
                  if (mounted) setState(() => busy = false);
                },
          child: const Text('同意して続ける'),
        ),
        TextButton(
          onPressed: busy
              ? null
              : () => perform(context, widget.client.signOut),
          child: const Text('ログアウト'),
        ),
      ]),
    ],
  );
}

class _AccountHome extends StatelessWidget {
  const _AccountHome(this.client);
  final CommunityClient client;
  @override
  Widget build(BuildContext context) {
    final me = client.me!;
    final avatar = me['avatar'] as String?;
    return ListView(
      key: const PageStorageKey('r06-account'),
      padding: const EdgeInsets.all(14),
      children: [
        ReaderPanel('マイページ', [
          ListTile(
            leading: avatar == null
                ? const CircleAvatar(child: Icon(Icons.person_outline))
                : ClipOval(
                    child: SizedBox(
                      width: 44,
                      height: 44,
                      child: PhotoFrame(client, avatar, full: true),
                    ),
                  ),
            title: Text('${me['name']}'),
            subtitle: Text('${me['bio']}'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => context.push('/profile/section/profile'),
          ),
        ]),
        ReaderPanel('投稿と保存', [
          for (final entry in const {
            'posts': '自分の投稿',
            'gallery': '自分の天体写真',
            'saved': '保存した投稿・写真',
            'content': '保存した天文情報',
            'event': '保存したイベント',
            'attendance': '参加予定',
            'following': 'フォロー中',
            'followers': 'フォロワー',
          }.entries)
            ListTile(
              title: Text(entry.value),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/profile/section/${entry.key}'),
            ),
        ]),
        ReaderPanel('アカウント', [
          for (final entry in const {
            'inbox': 'お知らせ',
            'notifications': '通知設定',
            'blocks': 'ブロックしたユーザー',
            'privacy': 'プライバシーとセキュリティ',
            'help': 'ヘルプ',
          }.entries)
            ListTile(
              title: Text(entry.value),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/profile/section/${entry.key}'),
            ),
          TextButton(
            onPressed: () => perform(context, client.signOut),
            child: const Text('ログアウト'),
          ),
        ]),
      ],
    );
  }
}

class AccountSection extends StatelessWidget {
  const AccountSection(this.client, this.section, {super.key});
  final CommunityClient client;
  final String section;
  @override
  Widget build(BuildContext context) {
    final owner = client.owner!;
    final header = [
      const Align(alignment: Alignment.centerLeft, child: BackButton()),
    ];
    final child = switch (section) {
      'profile' => ProfileEditor(client),
      'posts' || 'gallery' || 'saved' => MemberPostShelf(
        client,
        section,
        author: section == 'saved' ? null : owner,
      ),
      'content' || 'event' || 'attendance' => _ReadingShelf(client, section),
      'following' || 'followers' || 'blocks' => PeopleList(
        client,
        '/v1/members/$owner/$section',
        unblock: section == 'blocks',
      ),
      'inbox' => MemberPaged(
        fetch: (cursor) => client.read('/v1/inbox', query: {'before': ?cursor}),
        itemBuilder: (context, row) => ListTile(
          leading: Icon(
            row['seen'] == 0
                ? Icons.notifications_active_outlined
                : Icons.notifications_outlined,
          ),
          title: Text('${row['title']}'),
          subtitle: Text('${row['author']}さんからコメント'),
          onTap: () async {
            await perform(
              context,
              () => client.write(
                'PUT',
                '/v1/inbox/seen',
                body: {'id': row['id']},
              ),
            );
            client.invalidateContent();
            if (context.mounted) {
              context.push('/community/posts/${row['post']}');
            }
          },
        ),
      ),
      'notifications' => NotificationPreference(client),
      'privacy' => AccountPrivacy(client),
      'help' => ListView(
        padding: EdgeInsets.all(16),
        children: [
          const Text('詳細画面の「報告」から、投稿やコメントの問題を報告できます。'),
          TextButton(
            onPressed: () => showDialog<void>(
              context: context,
              builder: (_) => _AppealDialog(client),
            ),
            child: const Text('非表示の措置に異議を申し立てる'),
          ),
        ],
      ),
      _ => const Center(child: Text('項目が見つかりません。')),
    };
    return Column(
      children: [
        ...header,
        Expanded(child: child),
      ],
    );
  }
}

class MemberPostShelf extends StatefulWidget {
  const MemberPostShelf(this.client, this.section, {super.key, this.author});
  final CommunityClient client;
  final String section;
  final String? author;
  @override
  State<MemberPostShelf> createState() => _MemberPostShelfState();
}

class _MemberPostShelfState extends State<MemberPostShelf> {
  bool gallery = false;
  @override
  Widget build(BuildContext context) {
    final choose = widget.section == 'saved' || widget.section == 'person';
    final kind = gallery || widget.section == 'gallery' ? 'gallery' : 'board';
    return ListenableBuilder(
      listenable: widget.client,
      builder: (context, _) => MemberPaged(
        key: ValueKey((kind, widget.client.dataRevision)),
        fetch: (cursor) => widget.client.posts(
          kind: kind,
          cursor: cursor,
          saved: widget.section == 'saved',
          author: widget.author,
        ),
        header: choose
            ? [
                SegmentedButton<bool>(
                  segments: const [
                    ButtonSegment(value: false, label: Text('掲示板')),
                    ButtonSegment(value: true, label: Text('写真')),
                  ],
                  selected: {gallery},
                  onSelectionChanged: (v) => setState(() => gallery = v.single),
                ),
              ]
            : [],
        itemBuilder: (context, row) => PostTile(widget.client, row),
      ),
    );
  }
}

class PeopleList extends StatelessWidget {
  const PeopleList(
    this.client,
    this.path, {
    super.key,
    this.query,
    this.unblock = false,
  });
  final CommunityClient client;
  final String path;
  final String? query;
  final bool unblock;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: client,
    builder: (context, _) => MemberPaged(
      key: ValueKey(client.dataRevision),
      fetch: (cursor) =>
          client.read(path, query: {'after': ?cursor, 'q': ?query}),
      itemBuilder: (context, row) => ListTile(
        leading: const Icon(Icons.person_outline),
        title: Text('${row['name']}'),
        subtitle: Text('${row['bio']}', maxLines: 2),
        onTap: unblock
            ? null
            : () => context.push('/community/member/${row['id']}'),
        trailing: unblock
            ? TextButton(
                onPressed: () async {
                  if (await perform(
                    context,
                    () => client.write(
                      'DELETE',
                      '/v1/members/${row['id']}/block',
                    ),
                  )) {
                    client.invalidateContent();
                  }
                },
                child: const Text('解除'),
              )
            : null,
      ),
    ),
  );
}

class PersonPage extends StatefulWidget {
  const PersonPage(this.client, this.id, {super.key});
  final CommunityClient client;
  final String id;
  @override
  State<PersonPage> createState() => _PersonPageState();
}

class _PersonPageState extends State<PersonPage> {
  late Future<RecordMap> _person = widget.client.read(_path);
  String get _path => '/v1/members/${widget.id}';
  @override
  Widget build(BuildContext context) => FutureBuilder<RecordMap>(
    future: _person,
    builder: (context, state) {
      if (state.connectionState != ConnectionState.done) {
        return const Center(child: CircularProgressIndicator());
      }
      final row = state.data;
      if (row == null) {
        return MemberError(
          state.error ?? StateError('missing person'),
          retry: () => setState(() => _person = widget.client.read(_path)),
        );
      }
      final self = row['id'] == widget.client.owner;
      return Column(
        children: [
          Align(
            alignment: Alignment.centerLeft,
            child: BackButton(
              onPressed: () =>
                  context.canPop() ? context.pop() : context.go('/community'),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: ReaderPanel('${row['name']}', [
              if (row['avatar'] is String)
                ClipOval(
                  child: SizedBox.square(
                    dimension: 56,
                    child: PhotoFrame(
                      widget.client,
                      row['avatar'] as String,
                      full: true,
                    ),
                  ),
                ),
              Text('${row['bio']}'),
              if (!self)
                Wrap(
                  spacing: 8,
                  children: [
                    OutlinedButton(
                      onPressed: () async {
                        if (await perform(
                              context,
                              () => widget.client.write(
                                row['followed'] == 1 ? 'DELETE' : 'PUT',
                                '$_path/follow',
                              ),
                            ) &&
                            mounted) {
                          setState(() => _person = widget.client.read(_path));
                        }
                      },
                      child: Text(row['followed'] == 1 ? 'フォロー中' : 'フォローする'),
                    ),
                    TextButton(
                      onPressed: () => reportItem(
                        context,
                        widget.client,
                        'member',
                        widget.id,
                      ),
                      child: const Text('報告'),
                    ),
                    TextButton(
                      onPressed: () async {
                        if (await confirmAction(
                              context,
                              'ブロックしますか？',
                              'お互いの投稿と写真が表示されなくなります。',
                            ) &&
                            context.mounted &&
                            await perform(
                              context,
                              () => widget.client.write('PUT', '$_path/block'),
                            ) &&
                            context.mounted) {
                          widget.client.invalidateContent();
                          context.go('/community');
                        }
                      },
                      child: const Text('ブロック'),
                    ),
                  ],
                ),
            ]),
          ),
          Expanded(
            child: MemberPostShelf(widget.client, 'person', author: widget.id),
          ),
        ],
      );
    },
  );
}

class ProfileEditor extends StatefulWidget {
  const ProfileEditor(this.client, {super.key});
  final CommunityClient client;
  @override
  State<ProfileEditor> createState() => _ProfileEditorState();
}

class _ProfileEditorState extends State<ProfileEditor> {
  late final _name = TextEditingController(
    text: widget.client.me?['name'] as String?,
  );
  late final _bio = TextEditingController(
    text: widget.client.me?['bio'] as String?,
  );
  bool _busy = false, _removed = false;
  Object? _error;
  ProcessedPhoto? _avatar;
  @override
  void dispose() {
    _name.dispose();
    _bio.dispose();
    super.dispose();
  }

  Future<void> _change(bool pick) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (pick) {
        final file = await ImagePicker().pickImage(
          source: ImageSource.gallery,
          requestFullMetadata: false,
        );
        if (file != null) {
          _avatar = await processPicked(
            file,
            namespace: photoNamespace,
            avatar: true,
          );
          _removed = false;
        }
      } else {
        final avatar = _avatar;
        final id = avatar == null
            ? null
            : await widget.client.upload(avatar, 'avatar');
        await widget.client.write(
          'PATCH',
          '/v1/me',
          body: {
            'name': _name.text,
            'bio': _bio.text,
            if (id != null || _removed) 'avatar': id,
          },
        );
        await widget.client.refreshMe();
        if (mounted) context.pop();
      }
    } on Object catch (err) {
      _error = err;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(14),
    children: [
      ReaderPanel('プロフィールを編集', [
        TextField(
          controller: _name,
          maxLength: 36,
          enabled: !_busy,
          decoration: const InputDecoration(labelText: 'ニックネーム'),
        ),
        TextField(
          controller: _bio,
          maxLength: 400,
          maxLines: 4,
          enabled: !_busy,
          decoration: const InputDecoration(labelText: '自己紹介'),
        ),
        if (_avatar != null)
          Center(
            child: SizedBox.square(
              dimension: 64,
              child: Image.memory(_avatar!.full),
            ),
          ),
        Wrap(
          spacing: 8,
          children: [
            OutlinedButton(
              onPressed: _busy ? null : () => _change(true),
              child: const Text('写真を選択'),
            ),
            TextButton(
              onPressed: _busy
                  ? null
                  : () => setState(() {
                      _removed = true;
                      _avatar = null;
                    }),
              child: const Text('写真を外す'),
            ),
          ],
        ),
        if (_error != null) MemberError(_error!),
        FilledButton(
          onPressed: _busy ? null : () => _change(false),
          child: Text(_busy ? '処理中…' : '保存する'),
        ),
      ]),
    ],
  );
}

class NotificationPreference extends StatefulWidget {
  const NotificationPreference(this.client, {super.key});
  final CommunityClient client;
  @override
  State<NotificationPreference> createState() => _NotificationPreferenceState();
}

class _NotificationPreferenceState extends State<NotificationPreference> {
  late Future<RecordMap> _load = widget.client.read('/v1/inbox/settings');
  bool _pending = false;
  @override
  Widget build(BuildContext context) => FutureBuilder<RecordMap>(
    future: _load,
    builder: (context, state) {
      if (state.connectionState != ConnectionState.done) {
        return const Center(child: CircularProgressIndicator());
      }
      if (state.hasError) {
        return MemberError(
          state.error!,
          retry: () =>
              setState(() => _load = widget.client.read('/v1/inbox/settings')),
        );
      }
      return ListView(
        children: [
          SwitchListTile(
            title: const Text('コメントをお知らせに表示'),
            subtitle: const Text('アプリ内のお知らせのみ'),
            value: state.data?['enabled'] == true,
            onChanged: _pending
                ? null
                : (set) async {
                    setState(() => _pending = true);
                    await perform(
                      context,
                      () => widget.client.write(
                        'PUT',
                        '/v1/inbox/settings',
                        body: {'enabled': set},
                      ),
                    );
                    if (mounted) {
                      setState(() {
                        _pending = false;
                        _load = widget.client.read('/v1/inbox/settings');
                      });
                    }
                  },
          ),
        ],
      );
    },
  );
}

class AccountPrivacy extends StatelessWidget {
  const AccountPrivacy(this.client, {super.key});
  final CommunityClient client;
  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(14),
    children: [
      ReaderPanel('プライバシーとセキュリティ', [
        const Text('メールアドレスは認証のためだけに使用します。他のメンバーには表示されません。'),
        const Text('写真の位置情報とEXIFは処理時に除去します。'),
        TextButton(
          onPressed: () async {
            if (await confirmAction(
                  context,
                  'すべてのセッションを終了しますか？',
                  '次に利用する際はメールアドレスとパスワードでログインしてください。',
                ) &&
                context.mounted) {
              if (await perform(
                    context,
                    () => client.session.logout(everywhere: true),
                  ) &&
                  context.mounted) {
                context.go('/profile');
              }
            }
          },
          child: const Text('すべての端末からログアウト'),
        ),
        OutlinedButton(
          onPressed: () async {
            final confirmed = await showDialog<bool>(
              context: context,
              builder: (context) => DeleteAccountDialog(client),
            );
            if (confirmed == true && context.mounted) context.go('/profile');
          },
          child: const Text('アカウントを削除する'),
        ),
      ]),
    ],
  );
}

class _AppealDialog extends StatefulWidget {
  const _AppealDialog(this.client);
  final CommunityClient client;

  @override
  State<_AppealDialog> createState() => _AppealDialogState();
}

class _AppealDialogState extends State<_AppealDialog> {
  final _reference = TextEditingController();
  final _reason = TextEditingController();
  bool _sending = false;
  String? _validation;

  @override
  void dispose() {
    _reference.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _reference.text.trim();
    final reference = int.tryParse(text);
    final reason = _reason.text.trim();
    if (!RegExp(r'^[1-9][0-9]{0,15}$').hasMatch(text) ||
        reference == null ||
        reference > 9007199254740991 ||
        reason.length < 3) {
      setState(() => _validation = '受付番号と理由を確認してください。');
      return;
    }
    setState(() {
      _sending = true;
      _validation = null;
    });
    final saved = await perform(
      context,
      () => widget.client.write(
        'POST',
        '/v1/me/appeals',
        body: {'report': reference, 'body': reason},
      ),
      notice: '異議申し立てを受け付けました。',
    );
    if (!mounted) return;
    if (saved) {
      Navigator.pop(context);
    } else {
      setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('異議申し立て'),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text('ご自身の投稿やコメントが非表示になった場合に申し立てできます。'),
          TextField(
            controller: _reference,
            keyboardType: TextInputType.number,
            maxLength: 16,
            enabled: !_sending,
            decoration: const InputDecoration(labelText: '措置の受付番号'),
          ),
          TextField(
            controller: _reason,
            minLines: 2,
            maxLines: 5,
            maxLength: 2000,
            enabled: !_sending,
            decoration: InputDecoration(
              labelText: '理由',
              errorText: _validation,
            ),
          ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: _sending ? null : () => Navigator.pop(context),
        child: const Text('閉じる'),
      ),
      FilledButton(
        onPressed: _sending ? null : _send,
        child: const Text('提出する'),
      ),
    ],
  );
}

class DeleteAccountDialog extends StatefulWidget {
  const DeleteAccountDialog(this.client, {super.key});
  final CommunityClient client;
  @override
  State<DeleteAccountDialog> createState() => _DeleteAccountDialogState();
}

class _DeleteAccountDialogState extends State<DeleteAccountDialog> {
  final _password = TextEditingController();
  bool _pending = false;
  Object? _error;
  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('アカウントの削除'),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text('投稿や写真、保存項目が見られなくなります。パスワードを入力して確認してください。'),
          TextField(
            controller: _password,
            maxLength: 128,
            enabled: !_pending,
            obscureText: true,
            autocorrect: false,
            enableSuggestions: false,
            decoration: const InputDecoration(labelText: 'パスワード'),
          ),
          if (_error != null) MemberError(_error!),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: _pending ? null : () => Navigator.pop(context, false),
        child: const Text('やめる'),
      ),
      FilledButton(
        onPressed: _pending
            ? null
            : () async {
                if (_password.text.length < 8) return;
                setState(() => _pending = true);
                try {
                  await widget.client.removeAccount(_password.text);
                  if (context.mounted) Navigator.pop(context, true);
                } on Object catch (err) {
                  if (mounted) {
                    setState(() {
                      _error = err;
                      _pending = false;
                    });
                  }
                }
              },
        child: const Text('削除する'),
      ),
    ],
  );
}

class _ReadingShelf extends StatelessWidget {
  const _ReadingShelf(this.client, this.kind);
  final CommunityClient client;
  final String kind;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: client,
    builder: (context, _) => MemberPaged(
      key: ValueKey(client.dataRevision),
      fetch: (cursor) =>
          client.read('/v1/saves', query: {'kind': kind, 'after': ?cursor}),
      itemBuilder: (context, row) => ListTile(
        title: Text('${row['target']}'),
        onTap: () {
          final id = row['target'] as String;
          if (kind == 'content') {
            final split = id.indexOf('--');
            if (split > 0) {
              context.push(
                '/information/${id.substring(0, split)}/${id.substring(split + 2)}',
              );
            }
          } else {
            context.push('/events/$id');
          }
        },
        trailing: IconButton(
          tooltip: '保存を解除',
          icon: const Icon(Icons.bookmark_remove_outlined),
          onPressed: () async {
            if (await perform(
              context,
              () => client.write('DELETE', '/v1/saves/$kind/${row['target']}'),
            )) {
              client.invalidateContent();
            }
          },
        ),
      ),
    ),
  );
}

class ReadingSave extends ConsumerWidget {
  const ReadingSave(this.kind, this.id, {super.key, this.attendance = false});
  final String kind, id;
  final bool attendance;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final client = ref.watch(communityProvider);
    if (client == null) return const SizedBox.shrink();
    return ListenableBuilder(
      listenable: client,
      builder: (context, _) {
        if (!client.consented) return const SizedBox.shrink();
        return Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            OutlinedButton.icon(
              onPressed: () => perform(
                context,
                () => client.write('PUT', '/v1/saves/$kind/$id'),
                notice: '保存しました。',
              ),
              icon: const Icon(Icons.bookmark_add_outlined),
              label: const Text('マイページに保存'),
            ),
            if (attendance)
              TextButton.icon(
                onPressed: () => perform(
                  context,
                  () => client.write('PUT', '/v1/saves/attendance/$id'),
                  notice: '参加予定に追加しました。',
                ),
                icon: const Icon(Icons.event_available_outlined),
                label: const Text('参加予定に追加'),
              ),
          ],
        );
      },
    );
  }
}
