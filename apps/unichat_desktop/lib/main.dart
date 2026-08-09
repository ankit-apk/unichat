import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'app.dart';
import 'core/process/unichat_server_process.dart';
import 'core/window/window_bootstrap.dart';
import 'injection.dart';

// Process signals only on native (desktop) targets.
import 'dart:io' show Platform, ProcessSignal, exit;

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  await bootstrapWindowManager();

  final server = UnichatServerProcess();

  // Graceful shutdown when the process is terminated (desktop).
  if (!kIsWeb) {
    for (final signal in [
      if (!Platform.isWindows) ProcessSignal.sigint,
      if (!Platform.isWindows) ProcessSignal.sigterm,
    ]) {
      signal.watch().listen((_) async {
        await server.stop();
        exit(0);
      });
    }
  }

  await configureDependencies(serverProcess: server);

  runApp(UniChatApp(serverProcess: server));
}
