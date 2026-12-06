import 'package:material_ui/material_ui.dart';

import 'board.dart';
import 'client.dart';
import 'profile.dart';
import 'widgets.dart';

class CommunitySearch extends StatefulWidget {
  const CommunitySearch(this.client, this.initial, {super.key});
  final CommunityClient client;
  final String initial;
  @override
  State<CommunitySearch> createState() => _CommunitySearchState();
}

class _CommunitySearchState extends State<CommunitySearch>
    with RestorationMixin {
  final _type = RestorableInt(0);
  late final _query = RestorableTextEditingController(
    text: widget.initial.length <= 100 ? widget.initial : '',
  );
  late String _current = _query.value.text.trim();
  @override
  String get restorationId => 'r06-member-search';
  @override
  void restoreState(RestorationBucket? oldBucket, bool initialRestore) {
    registerForRestoration(_type, 'type');
    registerForRestoration(_query, 'query');
    _current = _query.value.text.trim();
  }

  @override
  void dispose() {
    _type.dispose();
    _query.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final type = _type.value;
    final kind = type == 1 || type == 4 ? 'gallery' : 'board';
    return Column(
      children: [
        Align(alignment: Alignment.centerLeft, child: const BackButton()),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: TextField(
            controller: _query.value,
            maxLength: 100,
            textInputAction: TextInputAction.search,
            onSubmitted: (v) => setState(() => _current = v.trim()),
            decoration: InputDecoration(
              labelText: 'コミュニティを検索',
              hintText: '天体名・画像・タグ・ユーザー',
              suffixIcon: IconButton(
                icon: const Icon(Icons.search),
                tooltip: '検索する',
                onPressed: () =>
                    setState(() => _current = _query.value.text.trim()),
              ),
            ),
          ),
        ),
        Wrap(
          spacing: 7,
          runSpacing: 6,
          children: [
            for (final (index, label) in const [
              '掲示板',
              'ユーザー写真',
              'ユーザー',
              '掲示板タグ',
              '写真タグ',
            ].indexed)
              ChoiceChip(
                label: Text(label),
                labelStyle: Theme.of(context).textTheme.labelLarge,
                selected: type == index,
                onSelected: (_) => setState(() => _type.value = index),
              ),
          ],
        ),
        Expanded(
          child: _current.isEmpty
              ? const Center(child: Text('検索する言葉を入力してください。'))
              : type == 2
              ? PeopleList(
                  widget.client,
                  '/v1/members',
                  query: _current,
                  key: ValueKey(_current),
                )
              : ListenableBuilder(
                  listenable: widget.client,
                  builder: (context, _) => MemberPaged(
                    key: ValueKey((type, _current, widget.client.dataRevision)),
                    fetch: (cursor) => widget.client.posts(
                      kind: kind,
                      cursor: cursor,
                      tag: type >= 3 ? _current : null,
                      query: type >= 3 ? null : _current,
                    ),
                    itemBuilder: (context, item) =>
                        PostTile(widget.client, item),
                  ),
                ),
        ),
      ],
    );
  }
}
