import 'package:equatable/equatable.dart';

/// Response from `GET /api/auth/status` and health auth flags.
class AuthStatusEntity extends Equatable {
  const AuthStatusEntity({
    required this.authRequired,
    this.token,
    this.tokenFile,
  });

  final bool authRequired;
  /// Present on loopback bootstrap so the client can store it once.
  final String? token;
  final String? tokenFile;

  @override
  List<Object?> get props => [authRequired, token, tokenFile];
}

/// Response from `GET /api/health`.
class HealthEntity extends Equatable {
  const HealthEntity({
    required this.ok,
    this.name,
    this.version,
    this.sandbox,
    this.authRequired,
  });

  final bool ok;
  final String? name;
  final String? version;
  final Map<String, dynamic>? sandbox;
  final bool? authRequired;

  @override
  List<Object?> get props => [ok, name, version, sandbox, authRequired];
}
