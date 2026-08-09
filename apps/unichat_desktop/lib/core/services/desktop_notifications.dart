import 'package:flutter/foundation.dart';
import 'package:local_notifier/local_notifier.dart';

// dart:io only on native.
import 'dart:io' show Platform;

/// OS notification wrapper (local_notifier). No-ops on web / when disabled.
class DesktopNotifications {
  DesktopNotifications._({required this.enabled});

  /// Live desktop instance.
  factory DesktopNotifications.desktop() =>
      DesktopNotifications._(enabled: _isDesktop);

  /// Silent stub for tests / web.
  static final DesktopNotifications noop =
      DesktopNotifications._(enabled: false);

  final bool enabled;
  bool _ready = false;

  static bool get _isDesktop {
    if (kIsWeb) return false;
    try {
      return Platform.isMacOS || Platform.isWindows || Platform.isLinux;
    } catch (_) {
      return false;
    }
  }

  Future<void> init() async {
    if (!enabled) return;
    try {
      await localNotifier.setup(appName: 'UniChat');
      _ready = true;
    } catch (_) {
      _ready = false;
    }
  }

  Future<void> notify({
    required String title,
    String? body,
    String? subtitle,
  }) async {
    if (!enabled || !_ready) return;
    try {
      final n = LocalNotification(
        title: title,
        subtitle: subtitle,
        body: body,
      );
      await n.show();
    } catch (_) {
      // Best-effort only.
    }
  }

  Future<void> notifyReadyToApply({String? detail}) => notify(
        title: 'Ready to apply',
        body: detail ?? 'Review and apply changes to your project',
      );

  Future<void> notifyFailed({String? detail}) => notify(
        title: 'Run failed',
        body: detail ?? 'The agent run failed — open UniChat for details',
      );

  Future<void> notifyPermissionRequest({
    String? title,
    String? body,
  }) =>
      notify(
        title: title ?? 'Permission request',
        body: body ?? 'An agent is waiting for your approval',
      );
}
