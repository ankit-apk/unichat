import 'package:equatable/equatable.dart';

import '../../core/utils/result.dart';

/// GET /api/health payload.
class HealthStatus extends Equatable {
  const HealthStatus({
    required this.ok,
    this.name = 'unichat',
    this.version,
    this.authRequired = false,
    this.sandbox,
  });

  final bool ok;
  final String name;
  final String? version;
  final bool authRequired;
  final Map<String, dynamic>? sandbox;

  @override
  List<Object?> get props => [ok, name, version, authRequired, sandbox];
}

/// GET /api/auth/status payload.
class AuthStatus extends Equatable {
  const AuthStatus({
    required this.authRequired,
    this.token,
    this.tokenFile,
  });

  final bool authRequired;

  /// Bootstrap token (loopback only when auth is required).
  final String? token;
  final String? tokenFile;

  @override
  List<Object?> get props => [authRequired, token, tokenFile];
}

/// Combined connect check for the desktop client.
class ConnectionStatus extends Equatable {
  const ConnectionStatus({
    required this.health,
    required this.auth,
    this.baseUrl = '',
  });

  final HealthStatus health;
  final AuthStatus auth;
  final String baseUrl;

  bool get isHealthy => health.ok;

  @override
  List<Object?> get props => [health, auth, baseUrl];
}

/// Port for health + auth bootstrap.
abstract class AuthRepository {
  Future<Result<HealthStatus>> health();

  Future<Result<AuthStatus>> authStatus();

  /// Health + auth status; optionally persist [token] when returned.
  Future<Result<ConnectionStatus>> connect({
    String? baseUrl,
    String? apiToken,
  });

  String? get storedToken;

  Future<void> setToken(String? token);
}
