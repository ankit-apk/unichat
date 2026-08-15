import 'package:dio/dio.dart';

import '../constants/api_constants.dart';

/// Web: never spawn Node. Attach to this origin if `/api/health` is there,
/// otherwise `http://127.0.0.1:8787` (typical `flutter run -d chrome`).
class UnichatServerProcess {
  UnichatServerProcess({
    this.preferredPort = 8787,
    this.startupTimeout = const Duration(seconds: 60),
  });

  final int preferredPort;
  final Duration startupTimeout;

  String _baseUrl = ApiConstants.defaultBaseUrl;

  String get baseUrl => _baseUrl;
  int get port {
    final uri = Uri.tryParse(_baseUrl);
    if (uri != null && uri.hasPort) return uri.port;
    return preferredPort;
  }

  bool get isManaged => false;
  String? get serverRoot => null;
  String get recentLog => '';

  Future<void> ensureRunning() async {
    final origin = Uri.base.origin;
    final candidates = <String>[];
    if (origin.isNotEmpty &&
        origin != 'null' &&
        !origin.startsWith('file:')) {
      candidates.add(origin);
    }
    if (!candidates.contains(ApiConstants.defaultBaseUrl)) {
      candidates.add(ApiConstants.defaultBaseUrl);
    }
    for (final url in candidates) {
      if (await _isHealthy(url)) {
        _baseUrl = url;
        return;
      }
    }
    _baseUrl = candidates.first;
  }

  Future<void> stop() async {}

  Future<bool> _isHealthy(String baseUrl) async {
    final dio = Dio(
      BaseOptions(
        baseUrl: baseUrl,
        connectTimeout: const Duration(seconds: 2),
        receiveTimeout: const Duration(seconds: 2),
        validateStatus: (c) => c != null && c >= 200 && c < 500,
      ),
    );
    try {
      final res = await dio.get(ApiConstants.healthPath);
      return res.statusCode == 200;
    } catch (_) {
      return false;
    } finally {
      dio.close(force: true);
    }
  }
}
