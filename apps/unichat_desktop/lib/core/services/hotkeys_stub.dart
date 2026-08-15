import 'package:flutter/foundation.dart';

/// Web: no global OS hotkeys.
class HotkeysService {
  HotkeysService();

  static bool get isSupported => false;

  Future<void> register({required VoidCallback onOpenDiff}) async {}

  Future<void> dispose() async {}
}
