import 'dart:async';
import 'dart:io' show Platform, ProcessSignal, exit;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:window_manager/window_manager.dart';

const _kWinW = 'unichat.window.width';
const _kWinH = 'unichat.window.height';
const _kWinX = 'unichat.window.x';
const _kWinY = 'unichat.window.y';

/// Initialize desktop window chrome and restore last size/position if present.
Future<void> bootstrapWindowManager() async {
  if (kIsWeb) return;
  if (!(Platform.isMacOS || Platform.isWindows || Platform.isLinux)) return;

  await windowManager.ensureInitialized();

  var size = const Size(1280, 800);
  Offset? position;
  try {
    final prefs = await SharedPreferences.getInstance();
    final w = prefs.getDouble(_kWinW);
    final h = prefs.getDouble(_kWinH);
    if (w != null && h != null && w >= 960 && h >= 640) {
      size = Size(w, h);
    }
    final x = prefs.getDouble(_kWinX);
    final y = prefs.getDouble(_kWinY);
    if (x != null && y != null) {
      position = Offset(x, y);
    }
  } catch (_) {
    // SharedPreferences optional; fall back to defaults.
  }

  final opts = WindowOptions(
    size: size,
    minimumSize: const Size(960, 640),
    center: position == null,
    title: 'UniChat',
  );

  await windowManager.waitUntilReadyToShow(opts, () async {
    if (position != null) {
      await windowManager.setPosition(position);
    }
    await windowManager.show();
    await windowManager.focus();
  });

  // Persist geometry when the user finishes resizing/moving.
  windowManager.addListener(_WindowGeometryListener());
}

class _WindowGeometryListener extends WindowListener {
  @override
  void onWindowMoved() => _persist();

  @override
  void onWindowResized() => _persist();

  Future<void> _persist() async {
    try {
      final bounds = await windowManager.getBounds();
      final prefs = await SharedPreferences.getInstance();
      await prefs.setDouble(_kWinW, bounds.width);
      await prefs.setDouble(_kWinH, bounds.height);
      await prefs.setDouble(_kWinX, bounds.left);
      await prefs.setDouble(_kWinY, bounds.top);
    } catch (_) {
      // Best-effort only.
    }
  }
}

Future<void> registerProcessShutdown(
  Future<void> Function() onShutdown,
) async {
  if (kIsWeb) return;
  for (final signal in [
    if (!Platform.isWindows) ProcessSignal.sigint,
    if (!Platform.isWindows) ProcessSignal.sigterm,
  ]) {
    signal.watch().listen((_) async {
      await onShutdown();
      exit(0);
    });
  }
}
