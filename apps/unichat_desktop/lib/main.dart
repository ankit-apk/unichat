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

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  await bootstrapWindowManager();

  final server = UnichatServerProcess();
  await registerProcessShutdown(() async {
    await _disposeDesktopServices();
    await server.stop();
  });

  await configureDependencies(serverProcess: server);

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
