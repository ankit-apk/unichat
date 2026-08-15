import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:hotkey_manager/hotkey_manager.dart';

// dart:io only on native.
import 'dart:io' show Platform;

/// Global / in-app desktop hotkeys for UniChat.
///
/// Cmd/Ctrl+Enter is handled in the composer. This service registers
/// Cmd/Ctrl+Shift+D → open diff when a run id is available.
class HotkeysService {
  HotkeysService();

  bool _registered = false;
  VoidCallback? _onOpenDiff;

  static bool get isSupported {
    if (kIsWeb) return false;
    try {
      return Platform.isMacOS || Platform.isWindows || Platform.isLinux;
    } catch (_) {
      return false;
    }
  }

  /// [onOpenDiff] is invoked for Cmd/Ctrl+Shift+D.
  Future<void> register({required VoidCallback onOpenDiff}) async {
    if (!isSupported) return;
    _onOpenDiff = onOpenDiff;
    if (_registered) return;

    final isMac = Platform.isMacOS;
    final mod = isMac ? HotKeyModifier.meta : HotKeyModifier.control;

    try {
      await hotKeyManager.register(
        HotKey(
          key: LogicalKeyboardKey.keyD,
          modifiers: [mod, HotKeyModifier.shift],
          scope: HotKeyScope.inapp,
        ),
        keyDownHandler: (_) => _onOpenDiff?.call(),
      );
      _registered = true;
    } catch (_) {
      // Hotkeys optional.
    }
  }

  Future<void> dispose() async {
    if (!_registered) return;
    try {
      await hotKeyManager.unregisterAll();
    } catch (_) {}
    _registered = false;
    _onOpenDiff = null;
  }
}
