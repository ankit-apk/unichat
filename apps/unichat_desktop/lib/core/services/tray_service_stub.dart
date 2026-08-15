/// Web: no system tray.
class TrayService {
  TrayService();

  static bool get isSupported => false;

  Future<void> start() async {}

  Future<void> dispose() async {}
}
