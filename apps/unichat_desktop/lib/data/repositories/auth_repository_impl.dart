import '../../core/network/connection_config.dart';
import '../../core/network/dio_client.dart';
import '../../core/utils/result.dart';
import '../../domain/repositories/auth_repository.dart';
import '../datasources/error_mapper.dart';
import '../datasources/secure_token_store.dart';
import '../datasources/unichat_remote_datasource.dart';

class AuthRepositoryImpl implements AuthRepository {
  AuthRepositoryImpl(this._client, this._remote, this._tokenStore);

  final DioClient _client;
  final UnichatRemoteDatasource _remote;
  final SecureTokenStore _tokenStore;

  @override
  String? get storedToken {
    final t = _client.config.apiToken;
    return t.isEmpty ? null : t;
  }

  @override
  Future<void> setToken(String? token) async {
    final t = (token ?? '').trim();
    _client.setToken(t);
    if (t.isEmpty) {
      await _tokenStore.clear();
    } else {
      await _tokenStore.setToken(t);
    }
  }

  void updateConfig(ConnectionConfig config) {
    _client.updateConfig(config);
  }

  ConnectionConfig get config => _client.config;

  @override
  Future<Result<HealthStatus>> health() async {
    try {
      final json = await _remote.health();
      Map<String, dynamic>? sandbox;
      final s = json['sandbox'];
      if (s is Map) sandbox = Map<String, dynamic>.from(s);
      return Success(
        HealthStatus(
          ok: json['ok'] == true,
          name: json['name']?.toString() ?? 'unichat',
          version: json['version']?.toString(),
          authRequired: json['authRequired'] == true,
          sandbox: sandbox,
        ),
      );
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<AuthStatus>> authStatus() async {
    try {
      final json = await _remote.authStatus();
      final status = AuthStatus(
        authRequired: json['authRequired'] == true,
        token: json['token']?.toString(),
        tokenFile: json['tokenFile']?.toString(),
      );
      final bootstrap = status.token;
      if (bootstrap != null &&
          bootstrap.isNotEmpty &&
          (_client.config.apiToken.isEmpty)) {
        await setToken(bootstrap);
      }
      return Success(status);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<ConnectionStatus>> connect({
    String? baseUrl,
    String? apiToken,
  }) async {
    if (baseUrl != null || apiToken != null) {
      _client.updateConfig(
        _client.config.copyWith(
          baseUrl: baseUrl,
          apiToken: apiToken,
        ),
      );
    }
    // Persist caller-supplied token (including empty → clear).
    if (apiToken != null) {
      await setToken(apiToken);
    }
    final healthResult = await health();
    final authResult = await authStatus();

    return healthResult.fold(
      (f) => Err(f),
      (h) => authResult.fold(
        (f) => Err(f),
        (a) => Success(
          ConnectionStatus(
            health: h,
            auth: a,
            baseUrl: _client.config.baseUrl,
          ),
        ),
      ),
    );
  }
}
