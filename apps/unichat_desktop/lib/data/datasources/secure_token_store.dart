import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Persists the UniChat API token.
///
/// Prefers platform secure storage (Keychain / Credential Manager / libsecret).
/// On Keychain failure (e.g. missing sandbox entitlement -34018), falls back to
/// in-memory + SharedPreferences so bootstrap/connect still works.
class SecureTokenStore {
  SecureTokenStore({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              mOptions: MacOsOptions(
                // Prefer the data-protection keychain path on modern macOS.
                usesDataProtectionKeychain: true,
              ),
            );

  static const key = 'unichat.apiToken';
  static const _prefsKey = 'unichat.apiToken.fallback';

  final FlutterSecureStorage _storage;

  /// Session cache — always authoritative after a successful read/write.
  String? _memory;

  /// True after we detect Keychain is unusable this process.
  bool _secureBroken = false;

  Future<String?> getToken() async {
    if (_memory != null) return _memory;

    if (!_secureBroken) {
      try {
        final v = await _storage.read(key: key);
        if (v != null && v.trim().isNotEmpty) {
          _memory = v.trim();
          return _memory;
        }
      } catch (e, st) {
        _secureBroken = true;
        debugPrint(
          'SecureTokenStore: Keychain read failed ($e); using prefs fallback.\n$st',
        );
      }
    }

    try {
      final prefs = await SharedPreferences.getInstance();
      final v = prefs.getString(_prefsKey)?.trim();
      if (v != null && v.isNotEmpty) {
        _memory = v;
        return v;
      }
    } catch (e) {
      debugPrint('SecureTokenStore: prefs read failed: $e');
    }
    return null;
  }

  Future<void> setToken(String token) async {
    final trimmed = token.trim();
    if (trimmed.isEmpty) {
      await clear();
      return;
    }
    _memory = trimmed;

    if (!_secureBroken) {
      try {
        await _storage.write(key: key, value: trimmed);
        // Best-effort: drop any legacy prefs copy once Keychain works.
        try {
          final prefs = await SharedPreferences.getInstance();
          await prefs.remove(_prefsKey);
        } catch (_) {}
        return;
      } catch (e, st) {
        _secureBroken = true;
        debugPrint(
          'SecureTokenStore: Keychain write failed ($e); using prefs fallback.\n$st',
        );
      }
    }

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefsKey, trimmed);
    } catch (e) {
      debugPrint('SecureTokenStore: prefs write failed: $e');
      // In-memory still holds the token for this session.
    }
  }

  Future<void> clear() async {
    _memory = null;
    if (!_secureBroken) {
      try {
        await _storage.delete(key: key);
      } catch (e) {
        _secureBroken = true;
        debugPrint('SecureTokenStore: Keychain delete failed: $e');
      }
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_prefsKey);
    } catch (_) {}
  }
}
