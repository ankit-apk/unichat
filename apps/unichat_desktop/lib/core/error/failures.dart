import 'package:equatable/equatable.dart';

/// Domain-level failure (no Flutter / Dio types).
sealed class Failure extends Equatable {
  const Failure(this.message);
  final String message;

  @override
  List<Object?> get props => [message];
}

final class NetworkFailure extends Failure {
  const NetworkFailure([super.message = 'Network error']);
}

final class ServerFailure extends Failure {
  const ServerFailure(super.message, {this.statusCode});
  final int? statusCode;

  @override
  List<Object?> get props => [message, statusCode];
}

final class AuthFailure extends Failure {
  const AuthFailure([super.message = 'Unauthorized']);
}

final class ParseFailure extends Failure {
  const ParseFailure([super.message = 'Failed to parse response']);
}

final class UnexpectedFailure extends Failure {
  const UnexpectedFailure([super.message = 'Unexpected error']);
}
