import 'package:flutter/foundation.dart';
import 'package:tray_manager/tray_manager.dart';
import 'package:window_manager/window_manager.dart';

import '../process/unichat_server_process.dart';
import '../../injection.dart';
import 'hotkeys.dart';

// dart:io only on native.
import 'dart:io' show Platform, exit;

/// System tray icon + menu: Show UniChat, Quit.
class TrayService with TrayListener {
  TrayService();

  bool _started = false;

  static bool get isSupported {
    if (kIsWeb) return false;
    try {
      return Platform.isMacOS || Platform.isWindows || Platform.isLinux;
    } catch (_) {
      return false;
    }
  }

  Future<void> start() async {
    if (!isSupported || _started) return;
    trayManager.addListener(this);
    try {
      final iconPath = Platform.isWindows
          ? 'assets/images/tray_icon.png'
          : 'assets/images/tray_icon.png';
      await trayManager.setIcon(
        iconPath,
        // Colored app icon — not a monochrome template.
        isTemplate: false,
      );
      await trayManager.setToolTip('UniChat');
      await trayManager.setContextMenu(
        Menu(
          items: [
            MenuItem(
              key: 'show',
              label: 'Show UniChat',
            ),
            MenuItem.separator(),
            MenuItem(
              key: 'quit',
              label: 'Quit',
            ),
          ],
        ),
      );
      _started = true;
    } catch (_) {
      // Tray is optional; app still works without it.
      trayManager.removeListener(this);
    }
  }

  Future<void> dispose() async {
    if (!_started) return;
    trayManager.removeListener(this);
    try {
      await trayManager.destroy();
    } catch (_) {}
    _started = false;
  }

  Future<void> _showWindow() async {
    try {
      await windowManager.show();
      await windowManager.focus();
    } catch (_) {}
  }

  Future<void> _quit() async {
    try {
      if (getIt.isRegistered<HotkeysService>()) {
        await getIt<HotkeysService>().dispose();
      }
    } catch (_) {}
    try {
      await dispose();
    } catch (_) {}
    // Always stop the managed UniChat server before exiting.
    try {
      if (getIt.isRegistered<UnichatServerProcess>()) {
        await getIt<UnichatServerProcess>().stop();
      }
    } catch (_) {}
    exit(0);
  }

  @override
  void onTrayIconMouseDown() {
    // Left-click: show window (macOS often uses right-click for menu).
    if (Platform.isMacOS) {
      trayManager.popUpContextMenu();
    } else {
      _showWindow();
    }
  }

  @override
  void onTrayIconRightMouseDown() {
    trayManager.popUpContextMenu();
  }

  @override
  void onTrayMenuItemClick(MenuItem menuItem) {
    switch (menuItem.key) {
      case 'show':
        _showWindow();
      case 'quit':
        _quit();
    }
  }
}
