import '../error/failures.dart';

/// Lightweight Result without external packages.
sealed class Result<T> {
  const Result();
  R fold<R>(R Function(Failure f) onFailure, R Function(T v) onSuccess);
  bool get isSuccess => this is Success<T>;
  T? get valueOrNull => this is Success<T> ? (this as Success<T>).value : null;
  Failure? get failureOrNull =>
      this is Err<T> ? (this as Err<T>).failure : null;
}

final class Success<T> extends Result<T> {
  const Success(this.value);
  final T value;

  @override
  R fold<R>(R Function(Failure f) onFailure, R Function(T v) onSuccess) =>
      onSuccess(value);
}

final class Err<T> extends Result<T> {
  const Err(this.failure);
  final Failure failure;

  @override
  R fold<R>(R Function(Failure f) onFailure, R Function(T v) onSuccess) =>
      onFailure(failure);
}
