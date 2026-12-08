import 'dart:async';
import 'dart:io';
import 'dart:math' show min;

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'features/network.dart';
import 'models.dart';
import 'visuals.dart';

enum PlacementPosition { notice, top, bottom }

typedef PlacementContext = ({String surface, String category, int? prefecture});
const homePlacements = (
  surface: 'home',
  category: 'home',
  prefecture: null as int?,
);

String? _region(int? code) => switch (code ?? 0) {
  1 => 'hokkaido',
  >= 2 && <= 7 => 'tohoku',
  >= 8 && <= 14 => 'kanto',
  >= 15 && <= 23 => 'chubu',
  >= 24 && <= 30 => 'kinki',
  >= 31 && <= 35 => 'chugoku',
  >= 36 && <= 39 => 'shikoku',
  >= 40 && <= 47 => 'kyushu-okinawa',
  _ => null,
};

class Placement {
  Placement._(Json data, this.position, int expires, int asOf, DateTime now)
    : title = text(data['title'], 120),
      body = text(
        data['body'],
        position == PlacementPosition.notice ? 2000 : 240,
      ),
      receipt = position == PlacementPosition.notice
          ? null
          : text(data['receipt'], 600),
      house = data['kind'] == 'house',
      image = data['image'] == '/creative/sample.png',
      destination = position == PlacementPosition.notice
          ? null
          : url(data['destination']),
      until = DateTime.fromMillisecondsSinceEpoch(
        min(expires, now.millisecondsSinceEpoch + expires - asOf),
      );

  final String title, body;
  final String? receipt, destination;
  final PlacementPosition position;
  final bool house, image;
  final DateTime until;
}

Map<PlacementPosition, Placement> decodePlacements(
  Json input,
  PlacementContext scope,
  DateTime now,
) {
  final asOf = input['asOf'], maximum = input['eligibleUntil'];
  if (input['fixture'] != true ||
      asOf is! int ||
      maximum is! int ||
      maximum <= asOf ||
      maximum - asOf > 60000 ||
      (now.millisecondsSinceEpoch - asOf).abs() > 120000) {
    return const {};
  }
  final results = <PlacementPosition, Placement>{};
  void add(Json data, PlacementPosition position) {
    final end = data['ends'];
    if (end is! int || end <= asOf || results.containsKey(position)) return;
    final cutoff = end < maximum ? end : maximum;
    results[position] = Placement._(data, position, cutoff, asOf, now);
  }

  if (input['notice'] case final Map<String, Object?> notice) {
    if (const [
      'important',
      'maintenance',
      'incident',
      'feature',
      'terms',
      'event',
    ].contains(notice['kind'])) {
      add(notice, PlacementPosition.notice);
    }
  }
  // The shipped detail, search and community pages can contain images whose
  // rights do not cover ads. Keep every one of these surfaces ad-free.
  if (!const ['home', 'events'].contains(scope.surface)) return results;
  for (final raw in entries(input['ads'], 2)) {
    final data = json(raw);
    if (data['slot'] == 'top' &&
        const ['direct', 'house'].contains(data['kind'])) {
      add(data, PlacementPosition.top);
    } else if (data['slot'] == 'bottom' && data['kind'] == 'banner') {
      add(data, PlacementPosition.bottom);
    }
  }
  return results;
}

class PlacementClient {
  PlacementClient(this.uri, this.transport, {this.clock = DateTime.now});
  final Uri uri;
  final IoApiTransport transport;
  final DateTime Function() clock;
  final _sent = <String>{};

  Future<Uint8List?> previewImage() async {
    try {
      final image = await transport.binary(
        uri.replace(path: '/creative/sample.png'),
        'GET',
        maxReplyBytes: 32000,
      );
      return image.status == 200 ? image.body : null;
    } on Exception {
      return null;
    }
  }

  Future<Map<PlacementPosition, Placement>> read(
    PlacementContext surface,
  ) async {
    final prefecture = surface.prefecture, region = _region(prefecture);
    try {
      final reply = await transport.send(
        uri.replace(
          path: '/v1/placements',
          queryParameters: {
            'surface': surface.surface,
            'category': surface.category,
            if (prefecture != null)
              'prefecture': prefecture.toString().padLeft(2, '0'),
            'region': ?region,
          },
        ),
        'GET',
        maxReplyBytes: 12000,
      );
      return reply.status == 200
          ? decodePlacements(decode(reply.body), surface, clock())
          : const {};
    } on Exception {
      return const {};
    }
  }

  Future<void> track(Placement value, String kind) async {
    final receipt = value.receipt;
    if (receipt == null ||
        !clock().isBefore(value.until) ||
        !_sent.add('$kind:$receipt')) {
      return;
    }
    if (_sent.length > 200) _sent.remove(_sent.first);
    try {
      await transport.send(
        uri.replace(path: '/v1/placements/events'),
        'POST',
        body: {'kind': kind, 'receipt': receipt},
        maxReplyBytes: 1024,
      );
    } on Exception {
      // Content remains usable when preview statistics are unavailable.
    }
  }
}

const r08LocalPreview =
    kDebugMode && bool.fromEnvironment('DEV_R08_PLACEMENTS');

const r08CatalogPreview = kDebugMode && bool.fromEnvironment('DEV_R08_CATALOG');

Uri r08LocalOrigin() => Uri(
  scheme: 'http',
  host: Platform.isAndroid ? '10.0.2.2' : '127.0.0.1',
  port: 8790,
);

IoApiTransport r08LocalTransport() => IoApiTransport(
  const Duration(seconds: 10),
  defaultHeaders: const {'host': 'localhost:8790'},
);

final placementClientProvider = Provider<PlacementClient?>((ref) {
  if (!r08LocalPreview) return null;
  final transport = r08LocalTransport();
  ref.onDispose(transport.close);
  return PlacementClient(r08LocalOrigin(), transport);
});

final placementsProvider = FutureProvider.autoDispose
    .family<Map<PlacementPosition, Placement>, PlacementContext>((
      ref,
      scope,
    ) async {
      final client = ref.watch(placementClientProvider);
      return client == null ? const {} : client.read(scope);
    });

final placementImageProvider = FutureProvider.autoDispose<Uint8List?>(
  (ref) async => ref.watch(placementClientProvider)?.previewImage(),
);

class PlacementSlot extends ConsumerWidget {
  const PlacementSlot(this.scope, this.position, {super.key});
  final PlacementContext scope;
  final PlacementPosition position;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!TickerMode.valuesOf(context).enabled ||
        ModalRoute.isCurrentOf(context) == false) {
      return const SizedBox.shrink();
    }
    final value = ref.watch(placementsProvider(scope)).asData?.value[position];
    if (value == null) return const SizedBox.shrink();
    return _PlacementCard(
      key: ValueKey((position, value.receipt, value.title, value.until)),
      value: value,
      client: ref.watch(placementClientProvider),
    );
  }
}

class _PlacementCard extends StatefulWidget {
  const _PlacementCard({required this.value, required this.client, super.key});
  final Placement value;
  final PlacementClient? client;

  @override
  State<_PlacementCard> createState() => _PlacementCardState();
}

class _PlacementCardState extends State<_PlacementCard> {
  Timer? _timer;
  bool _expired = false;

  @override
  void initState() {
    super.initState();
    final current = widget.client?.clock() ?? DateTime.now();
    _expired = !current.isBefore(widget.value.until);
    if (_expired) return;
    _timer = Timer(widget.value.until.difference(current), () {
      if (mounted) setState(() => _expired = true);
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted ||
          _expired ||
          !TickerMode.valuesOf(context).enabled ||
          ModalRoute.isCurrentOf(context) == false) {
        return;
      }
      final client = widget.client;
      if (client != null) unawaited(client.track(widget.value, 'impression'));
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_expired) return const SizedBox.shrink();
    final item = widget.value;
    final notice = item.position == PlacementPosition.notice;
    final label = notice
        ? '重要なお知らせ'
        : item.house
        ? '広告 · 自社アプリ'
        : '広告';
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: SizedBox(
        width: double.infinity,
        child: Card(
          color: panel,
          margin: EdgeInsets.zero,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: const TextStyle(
                    color: gold,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(item.title, maxLines: 2, overflow: TextOverflow.ellipsis),
                if (item.position != PlacementPosition.bottom)
                  Text(item.body, maxLines: 3, overflow: TextOverflow.ellipsis),
                if (item.image && item.position != PlacementPosition.bottom)
                  Consumer(
                    builder: (context, ref, child) {
                      final bytes = ref.watch(placementImageProvider).value;
                      return bytes == null
                          ? const SizedBox.shrink()
                          : Image.memory(
                              bytes,
                              width: 48,
                              height: 48,
                              semanticLabel: '広告画像',
                              errorBuilder: (context, error, stack) =>
                                  const SizedBox.shrink(),
                            );
                    },
                  ),
                if (!notice &&
                    item.destination != null &&
                    widget.client != null)
                  TextButton(
                    onPressed: () =>
                        unawaited(widget.client!.track(item, 'click')),
                    child: const Text('リンクの動作を試す（合成）'),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
