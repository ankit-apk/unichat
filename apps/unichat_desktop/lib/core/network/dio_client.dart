import 'package:dio/dio.dart';

import '../constants/api_constants.dart';
import 'connection_config.dart';

/// Shared [Dio] instance for UniChat server HTTP + NDJSON streams.
///
/// Auth: when [ConnectionConfig.apiToken] is non-empty, requests include
/// `Authorization: Bearer <token>` and `X-Unichat-Token: <token>`.
class DioClient {
  DioClient({ConnectionConfig? config})
      : _config = config ?? const ConnectionConfig() {
    _dio = Dio(
      BaseOptions(
        baseUrl: _normalizeBaseUrl(_config.baseUrl),
        connectTimeout: ApiConstants.connectTimeout,
        receiveTimeout: ApiConstants.receiveTimeout,
        sendTimeout: ApiConstants.connectTimeout,
        headers: const {
          Headers.contentTypeHeader: Headers.jsonContentType,
          Headers.acceptHeader: Headers.jsonContentType,
        },
        // Server often returns application/json; streaming overrides per call.
        responseType: ResponseType.json,
        validateStatus: (code) => code != null && code >= 200 && code < 300,
      ),
    );

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final token = _config.apiToken.trim();
          if (token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
            options.headers['X-Unichat-Token'] = token;
          } else {
            options.headers.remove('Authorization');
            options.headers.remove('X-Unichat-Token');
          }
          handler.next(options);
        },
      ),
    );
  }

  late final Dio _dio;
  ConnectionConfig _config;

  Dio get dio => _dio;

  ConnectionConfig get config => _config;

  /// Point the client at a new base URL and/or token.
  void updateConfig(ConnectionConfig config) {
    _config = config;
    _dio.options.baseUrl = _normalizeBaseUrl(config.baseUrl);
  }

  void setToken(String token) {
    updateConfig(_config.copyWith(apiToken: token));
  }

  static String _normalizeBaseUrl(String url) {
    final trimmed = url.trim();
    if (trimmed.isEmpty) return ApiConstants.defaultBaseUrl;
    return trimmed.endsWith('/')
        ? trimmed.substring(0, trimmed.length - 1)
        : trimmed;
  }
}
