import 'package:flutter_test/flutter_test.dart';
import 'package:hoshizora_hiroba/features/network.dart';
import 'package:hoshizora_hiroba/models.dart';
import 'package:hoshizora_hiroba/placements.dart';

class _LocalBinding extends AutomatedTestWidgetsFlutterBinding {
  @override
  bool get overrideHttpClient => false;
}

void main() {
  _LocalBinding();
  test(
    'reads DEV-R08 placements and the current R04 catalog over loopback',
    () async {
      final origin = r08LocalOrigin();
      final transport = r08LocalTransport();
      addTearDown(transport.close);
      final client = PlacementClient(origin, transport);
      final layout = await client.read(homePlacements);
      expect(layout[PlacementPosition.notice]?.title, 'メンテナンスのお知らせ');
      expect(layout.containsKey(PlacementPosition.top), isFalse);
      expect(layout.containsKey(PlacementPosition.bottom), isFalse);

      final data = ApiClient(origin, transport: r08LocalTransport());
      addTearDown(data.close);
      final detail = CatalogDetail.from(
        await data.read('/v1/content/r07-news'),
      );
      expect(detail.entry.key, 'r07-news');
      expect(detail.entry.kind, ContentKind.news);
    },
  );
}
