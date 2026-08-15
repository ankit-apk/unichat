/// Web: in-app UI is the notification surface.
class DesktopNotifications {
  DesktopNotifications._({required this.enabled});

  factory DesktopNotifications.desktop() =>
      DesktopNotifications._(enabled: false);

  static final DesktopNotifications noop =
      DesktopNotifications._(enabled: false);

  final bool enabled;

  Future<void> init() async {}

  Future<void> notify({
    required String title,
    String? body,
    String? subtitle,
  }) async {}

  Future<void> notifyReadyToApply({String? detail}) async {}

  Future<void> notifyFailed({String? detail}) async {}

  Future<void> notifyPermissionRequest({
    String? title,
    String? body,
  }) async {}
}
