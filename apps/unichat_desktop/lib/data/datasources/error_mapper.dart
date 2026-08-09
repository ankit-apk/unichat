import 'package:dio/dio.dart';

import '../../core/error/failures.dart';

/// Map transport / HTTP errors to domain [Failure]s.
Failure mapDioException(DioException e) {
  switch (e.type) {
    case DioExceptionType.connectionTimeout:
    case DioExceptionType.sendTimeout:
    case DioExceptionType.receiveTimeout:
    case DioExceptionType.connectionError:
      return NetworkFailure(
        e.message?.isNotEmpty == true ? e.message! : 'Network error',
      );
    case DioExceptionType.cancel:
      return const UnexpectedFailure('Request cancelled');
    case DioExceptionType.badCertificate:
      return const NetworkFailure('Bad TLS certificate');
    case DioExceptionType.badResponse:
    case DioExceptionType.unknown:
    default:
      break;
  }

  final status = e.response?.statusCode;
  final msg = extractErrorMessage(e.response?.data) ??
      e.message ??
      'Request failed';

  if (status == 401 || status == 403) {
    return AuthFailure(msg);
  }
  if (status != null) {
    return ServerFailure(msg, statusCode: status);
  }
  return UnexpectedFailure(msg);
}

Failure mapAnyError(Object e) {
  if (e is DioException) return mapDioException(e);
  if (e is FormatException) {
    return ParseFailure(e.message);
  }
  if (e is Failure) return e;
  return UnexpectedFailure(e.toString());
}

/// Pull `{ "error": "..." }` or string body from server responses.
String? extractErrorMessage(Object? data) {
  if (data == null) return null;
  if (data is String) {
    final t = data.trim();
    return t.isEmpty ? null : t;
  }
  if (data is Map) {
    final err = data['error'] ?? data['message'] ?? data['detail'];
    if (err != null) return err.toString();
  }
  return null;
}

/// Ensure [data] is a JSON object map.
Map<String, dynamic> asJsonMap(Object? data, {String context = 'response'}) {
  if (data is Map<String, dynamic>) return data;
  if (data is Map) return Map<String, dynamic>.from(data);
  throw FormatException('Expected JSON object for $context, got ${data.runtimeType}');
}

List<Map<String, dynamic>> asJsonMapList(
  Object? data, {
  String context = 'response',
}) {
  if (data is! List) {
    throw FormatException('Expected JSON array for $context, got ${data.runtimeType}');
  }
  final out = <Map<String, dynamic>>[];
  for (final item in data) {
    if (item is Map<String, dynamic>) {
      out.add(item);
    } else if (item is Map) {
      out.add(Map<String, dynamic>.from(item));
    } else {
      throw FormatException(
        'Expected object elements in $context, got ${item.runtimeType}',
      );
    }
  }
  return out;
}
