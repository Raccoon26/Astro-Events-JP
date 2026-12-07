import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show appFlavor;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app.dart';
import 'project.dart';

void main() {
  if (!kDebugMode && !(kProfileMode && appFlavor == 'preview')) {
    runApp(
      const Directionality(
        textDirection: TextDirection.ltr,
        child: Center(child: Text('星空ひろばは公開準備中です。')),
      ),
    );
    return;
  }
  runApp(ProviderScope(child: FoundationApp(project)));
}
