import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app.dart';
import 'project.dart';

void main() => runApp(ProviderScope(child: FoundationApp(project)));
