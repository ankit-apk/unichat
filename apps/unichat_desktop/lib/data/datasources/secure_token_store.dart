import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Persists the UniChat API token in platform secure storage
/// (Keychain on macOS, Credential Manager on Windows, libsecret on Linux).
class SecureTokenStore {
  SecureTokenStore({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();

  static const key = 'unichat.apiToken';

  final FlutterSecureStorage _storage;

  Future<String?> getToken() => _storage.read(key: key);

  Future<void> setToken(String token) async {
    final trimmed = token.trim();
    if (trimmed.isEmpty) {
      await clear();
      return;
    }
    await _storage.write(key: key, value: trimmed);
  }

  Future<void> clear() => _storage.delete(key: key);
}
