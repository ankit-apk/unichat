import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'app.dart';
import 'core/process/unichat_server_process.dart';
import 'core/services/desktop_notifications.dart';
import 'core/services/hotkeys.dart';
import 'core/services/tray_service.dart';
import 'core/window/window_bootstrap.dart';
import 'injection.dart';
import 'presentation/bloc/chat/chat_cubit.dart';
import 'presentation/bloc/run/run_cubit.dart';
import 'presentation/router/app_router.dart';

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
        await _disposeDesktopServices();
        await server.stop();
        exit(0);
      });
    }
  }

  await configureDependencies(serverProcess: server);

  // Desktop OS integrations (notifications, tray, hotkeys).
  if (!kIsWeb) {
    await _bootstrapDesktopServices();
  }

  runApp(UniChatApp(serverProcess: server));
}

Future<void> _bootstrapDesktopServices() async {
  try {
    await getIt<DesktopNotifications>().init();
  } catch (_) {}

  try {
    await getIt<TrayService>().start();
  } catch (_) {}

  try {
    await getIt<HotkeysService>().register(
      onOpenDiff: () {
        final runId = getIt<RunCubit>().state.runId;
        if (runId == null || runId.isEmpty) return;
        final folder = getIt<ChatCubit>().state.folder;
        pushDiffInspectorFromRoot(
          runId: runId,
          folder: folder.isNotEmpty ? folder : null,
        );
      },
    );
  } catch (_) {}
}

Future<void> _disposeDesktopServices() async {
  try {
    if (getIt.isRegistered<HotkeysService>()) {
      await getIt<HotkeysService>().dispose();
    }
  } catch (_) {}
  try {
    if (getIt.isRegistered<TrayService>()) {
      await getIt<TrayService>().dispose();
    }
  } catch (_) {}
}
