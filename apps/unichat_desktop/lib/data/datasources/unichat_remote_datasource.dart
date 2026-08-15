import 'package:dio/dio.dart';

import '../../core/constants/api_constants.dart';
import '../../core/network/dio_client.dart';
import 'error_mapper.dart';
import 'ndjson_stream.dart';

/// Low-level UniChat HTTP + NDJSON API.
///
/// Throws [DioException] / [FormatException] on failure; repositories map to [Failure].
class UnichatRemoteDatasource {
  UnichatRemoteDatasource(this._client);

  final DioClient _client;

  Dio get _dio => _client.dio;

  // --- Health / auth -------------------------------------------------------

  Future<Map<String, dynamic>> health() async {
    final res = await _dio.get<dynamic>(ApiConstants.healthPath);
    return asJsonMap(res.data, context: 'health');
  }

  Future<Map<String, dynamic>> authStatus() async {
    final res = await _dio.get<dynamic>(ApiConstants.authStatusPath);
    return asJsonMap(res.data, context: 'auth/status');
  }

  // --- Settings ------------------------------------------------------------

  Future<Map<String, dynamic>> getSettings() async {
    final res = await _dio.get<dynamic>(ApiConstants.settingsPath);
    return asJsonMap(res.data, context: 'settings');
  }

  Future<Map<String, dynamic>> patchSettings(Map<String, dynamic> body) async {
    final res = await _dio.patch<dynamic>(
      ApiConstants.settingsPath,
      data: body,
    );
    return asJsonMap(res.data, context: 'settings patch');
  }

  // --- Conversations -------------------------------------------------------

  Future<List<Map<String, dynamic>>> listConversations() async {
    final res = await _dio.get<dynamic>(ApiConstants.conversationsPath);
    return asJsonMapList(res.data, context: 'conversations');
  }

  Future<Map<String, dynamic>> createConversation(
    Map<String, dynamic> body,
  ) async {
    final res = await _dio.post<dynamic>(
      ApiConstants.conversationsPath,
      data: body,
    );
    return asJsonMap(res.data, context: 'create conversation');
  }

  /// Full conversation payload: `{ conversation, timeline, runs, agentContext }`.
  Future<Map<String, dynamic>> getConversation(String id) async {
    final res = await _dio.get<dynamic>(
      '${ApiConstants.conversationsPath}/$id',
    );
    return asJsonMap(res.data, context: 'conversation');
  }

  Future<Map<String, dynamic>> patchConversation(
    String id,
    Map<String, dynamic> body,
  ) async {
    final res = await _dio.patch<dynamic>(
      '${ApiConstants.conversationsPath}/$id',
      data: body,
    );
    return asJsonMap(res.data, context: 'patch conversation');
  }

  Future<List<Map<String, dynamic>>> getTimeline(String conversationId) async {
    final res = await _dio.get<dynamic>(
      '${ApiConstants.conversationsPath}/$conversationId/timeline',
    );
    return asJsonMapList(res.data, context: 'timeline');
  }

  Future<Map<String, dynamic>> approvePlan(
    String conversationId, {
    String action = 'approve',
  }) async {
    final res = await _dio.post<dynamic>(
      '${ApiConstants.conversationsPath}/$conversationId/plan/approve',
      data: {'action': action},
    );
    return asJsonMap(res.data, context: 'plan approve');
  }

  // --- Round table (D036) --------------------------------------------------

  Future<Map<String, dynamic>> getRoundTableSetupOptions() async {
    final res = await _dio.get<dynamic>(
      '${ApiConstants.roundTablesPath}/setup-options',
    );
    return asJsonMap(res.data, context: 'round-table setup-options');
  }

  Future<Map<String, dynamic>> createRoundTable(
    Map<String, dynamic> body,
  ) async {
    final res = await _dio.post<dynamic>(
      ApiConstants.roundTablesPath,
      data: body,
    );
    return asJsonMap(res.data, context: 'create round-table');
  }

  Future<Map<String, dynamic>> getRoundTable(String id) async {
    final res = await _dio.get<dynamic>('${ApiConstants.roundTablesPath}/$id');
    return asJsonMap(res.data, context: 'round-table');
  }

  Stream<Map<String, dynamic>> startRoundTableStream(String id) {
    return postNdjson(
      _dio,
      '${ApiConstants.roundTablesPath}/$id/start',
      data: const <String, dynamic>{},
    );
  }

  Future<Map<String, dynamic>> exportRoundTable(
    String id, {
    String? conversationId,
    String? title,
  }) async {
    final res = await _dio.post<dynamic>(
      '${ApiConstants.roundTablesPath}/$id/export',
      data: {'conversationId': ?conversationId, 'title': ?title},
    );
    return asJsonMap(res.data, context: 'round-table export');
  }

  // --- Runs ----------------------------------------------------------------

  Future<List<Map<String, dynamic>>> listRuns() async {
    final res = await _dio.get<dynamic>(ApiConstants.runsPath);
    return asJsonMapList(res.data, context: 'runs');
  }

  Future<Map<String, dynamic>> getRun(String id) async {
    final res = await _dio.get<dynamic>('${ApiConstants.runsPath}/$id');
    return asJsonMap(res.data, context: 'run');
  }

  /// `POST /api/runs` → NDJSON lines (`start` / `event` / `done` / `error` / …).
  Stream<Map<String, dynamic>> startRunStream(Map<String, dynamic> body) {
    return postNdjson(_dio, ApiConstants.runsPath, data: body);
  }

  Stream<Map<String, dynamic>> reviewRunStream(
    String id, {
    Map<String, dynamic>? reviewer,
  }) {
    return postNdjson(
      _dio,
      '${ApiConstants.runsPath}/$id/review',
      data: {'reviewer': ?reviewer},
    );
  }

  Stream<Map<String, dynamic>> createTicketsStream(
    String id, {
    Map<String, dynamic>? proposer,
  }) {
    return postNdjson(
      _dio,
      '${ApiConstants.runsPath}/$id/tickets',
      data: {'proposer': ?proposer},
    );
  }

  Future<Map<String, dynamic>> applyRun(
    String id, {
    List<String>? paths,
    bool force = false,
  }) async {
    final res = await _dio.post<dynamic>(
      '${ApiConstants.runsPath}/$id/apply',
      data: {'paths': ?paths, if (force) 'force': true},
    );
    return asJsonMap(res.data, context: 'apply run');
  }

  Future<Map<String, dynamic>> listPermissions({String? conversationId}) async {
    final res = await _dio.get<dynamic>(
      '/api/permissions',
      queryParameters: {'conversationId': ?conversationId},
    );
    return asJsonMap(res.data, context: 'permissions');
  }

  Future<Map<String, dynamic>> resolvePermission(
    String id,
    String optionId,
  ) async {
    final res = await _dio.post<dynamic>(
      '/api/permissions/$id/resolve',
      data: {'optionId': optionId},
    );
    return asJsonMap(res.data, context: 'permission resolve');
  }

  Future<Map<String, dynamic>> gitCheckout(String folder, String branch) async {
    final res = await _dio.post<dynamic>(
      '/api/git/checkout',
      data: {'folder': folder, 'name': branch},
    );
    return asJsonMap(res.data, context: 'git checkout');
  }

  Future<Map<String, dynamic>> gitCreateBranch(
    String folder,
    String name, {
    bool checkout = true,
  }) async {
    final res = await _dio.post<dynamic>(
      '/api/git/create-branch',
      data: {'folder': folder, 'name': name, 'checkout': checkout},
    );
    return asJsonMap(res.data, context: 'git create-branch');
  }

  Future<Map<String, dynamic>> cancelRun(String id) async {
    final res = await _dio.post<dynamic>(
      '${ApiConstants.runsPath}/$id/cancel',
      data: const {},
    );
    return asJsonMap(res.data, context: 'cancel run');
  }

  Future<Map<String, dynamic>> resumeApply(String id) async {
    final res = await _dio.post<dynamic>(
      '${ApiConstants.runsPath}/$id/resume-apply',
      data: const {},
    );
    return asJsonMap(res.data, context: 'resume-apply');
  }

  Stream<Map<String, dynamic>> retryRunStream(String id, {String? stage}) {
    return postNdjson(
      _dio,
      '${ApiConstants.runsPath}/$id/retry',
      data: {'stage': ?stage},
    );
  }

  Stream<Map<String, dynamic>> moreCyclesStream(
    String id, {
    int? additionalRounds,
  }) {
    return postNdjson(
      _dio,
      '${ApiConstants.runsPath}/$id/more-cycles',
      data: {'additionalRounds': ?additionalRounds},
    );
  }

  Future<Map<String, dynamic>> getRunDiff(String id) async {
    final res = await _dio.get<dynamic>('${ApiConstants.runsPath}/$id/diff');
    return asJsonMap(res.data, context: 'run diff');
  }

  Future<Map<String, dynamic>> getRunReport(String id) async {
    final res = await _dio.get<dynamic>('${ApiConstants.runsPath}/$id/report');
    return asJsonMap(res.data, context: 'run report');
  }

  // --- Git (optional) ------------------------------------------------------

  Future<Map<String, dynamic>> gitStatus(String folder) async {
    final res = await _dio.get<dynamic>(
      ApiConstants.gitStatusPath,
      queryParameters: {'folder': folder},
    );
    return asJsonMap(res.data, context: 'git status');
  }

  Future<Map<String, dynamic>> gitBranches(String folder) async {
    final res = await _dio.get<dynamic>(
      '/api/git/branches',
      queryParameters: {'folder': folder},
    );
    return asJsonMap(res.data, context: 'git branches');
  }
}
