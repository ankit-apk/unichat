import '../../core/utils/result.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/entities/agent_profile.dart';
import '../../domain/entities/diff.dart';
import '../../domain/entities/run.dart';
import '../../domain/entities/timeline_event.dart';
import '../../domain/repositories/run_repository.dart';
import '../datasources/error_mapper.dart';
import '../datasources/unichat_remote_datasource.dart';
import '../models/run_model.dart';
import '../models/timeline_event_model.dart';

class RunRepositoryImpl implements RunRepository {
  RunRepositoryImpl(this._remote);

  final UnichatRemoteDatasource _remote;

  @override
  Future<Result<List<RunEntity>>> listRuns({String? conversationId}) async {
    try {
      final rows = await _remote.listRuns();
      var list = rows.map((j) => RunModel.fromJson(j).toEntity()).toList();
      if (conversationId != null) {
        list = list.where((r) => r.conversationId == conversationId).toList();
      }
      return Success(list);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<RunEntity>> getRun(String runId) async {
    try {
      final json = await _remote.getRun(runId);
      return Success(RunModel.fromJson(json).toEntity());
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Stream<TimelineEventEntity> startRun(StartRunParams params) async* {
    final body = <String, dynamic>{
      'folder': params.folder,
      'prompt': params.prompt,
      if (params.conversationId != null)
        'conversationId': params.conversationId,
      if (params.title != null) 'title': params.title,
      if (params.mode != null) 'mode': params.mode!.apiValue,
      if (params.workflowId != null) 'workflowId': params.workflowId,
      if (params.recipeId != null) 'recipeId': params.recipeId,
      if (params.ticketId != null) 'ticketId': params.ticketId,
      if (params.baselineMode != null) 'baselineMode': params.baselineMode,
      if (params.testCommand != null) 'testCommand': params.testCommand,
      if (params.maxRounds != null) 'maxRounds': params.maxRounds,
      if (params.autoApply != null) 'autoApply': params.autoApply,
      if (params.autoApprovePermissions != null)
        'autoApprovePermissions': params.autoApprovePermissions,
      if (params.clarifyFirst != null) 'clarifyFirst': params.clarifyFirst,
      if (params.forceNewSessions) 'forceNewSessions': true,
      if (params.proposer != null) 'proposer': params.proposer!.toJson(),
      if (params.reviewer != null) 'reviewer': params.reviewer!.toJson(),
    };

    var conversationId = params.conversationId ?? '';

    try {
      await for (final line in _remote.startRunStream(body)) {
        final cid = line['conversationId']?.toString();
        if (cid != null && cid.isNotEmpty) {
          conversationId = cid;
        }
        final projected = _projectNdjsonLine(line, conversationId);
        if (projected != null) {
          yield projected;
        }
      }
    } catch (e) {
      throw mapAnyError(e);
    }
  }

  @override
  Stream<TimelineEventEntity> reviewRun(
    String runId, {
    AgentSelectionEntity? reviewer,
  }) async* {
    try {
      await for (final line in _remote.reviewRunStream(
        runId,
        reviewer: reviewer?.toJson(),
      )) {
        final projected = _projectNdjsonLine(line, '');
        if (projected != null) yield projected;
      }
    } catch (e) {
      throw mapAnyError(e);
    }
  }

  @override
  Stream<TimelineEventEntity> createTickets(
    String runId, {
    AgentSelectionEntity? proposer,
  }) async* {
    try {
      await for (final line in _remote.createTicketsStream(
        runId,
        proposer: proposer?.toJson(),
      )) {
        final projected = _projectNdjsonLine(line, '');
        if (projected != null) yield projected;
      }
    } catch (e) {
      throw mapAnyError(e);
    }
  }

  /// Map NDJSON envelopes (`start` / `event` / `done` / `error` / …)
  /// into [TimelineEventEntity] for the chat / run UI.
  TimelineEventEntity? _projectNdjsonLine(
    Map<String, dynamic> line,
    String conversationId,
  ) {
    final type = line['type']?.toString();

    // Nested timeline event from the orchestrator.
    if (type == 'event') {
      final event = line['event'];
      if (event is Map) {
        final map = Map<String, dynamic>.from(event);
        map.putIfAbsent('conversationId', () => conversationId);
        return TimelineEventModel.fromJson(map).toEntity();
      }
      return null;
    }

    // Already a timeline-shaped object.
    if (line.containsKey('kind') && line.containsKey('summary')) {
      final map = Map<String, dynamic>.from(line);
      map.putIfAbsent('conversationId', () => conversationId);
      return TimelineEventModel.fromJson(map).toEntity();
    }

    // Stream control envelopes.
    if (type == null) return null;

    final now = DateTime.now();
    final run = line['run'];
    final runMap = run is Map ? Map<String, dynamic>.from(run) : null;
    final runId = line['runId']?.toString() ?? runMap?['id']?.toString();

    String kind;
    String summary;
    var chatVisible = false;

    switch (type) {
      case 'start':
        kind = line['retry'] == true
            ? 'run_retry'
            : (line['moreCycles'] == true ? 'more_cycles' : 'run_start');
        summary = line['retry'] == true
            ? 'Retrying run…'
            : (line['moreCycles'] == true
                  ? 'Continuing with more revision cycles…'
                  : 'Run started');
      case 'done':
        kind = 'run_done';
        final state = runMap?['state']?.toString();
        summary = state == null ? 'Run finished' : 'Run finished ($state)';
      case 'error':
        kind = 'error';
        summary = line['error']?.toString() ?? 'Run error';
        chatVisible = true;
      case 'permission':
        kind = 'permission';
        summary = line['message']?.toString() ?? 'Agent permission requested';
        chatVisible = true;
      case 'slash':
        kind = 'slash';
        summary =
            line['message']?.toString() ??
            'Slash command: ${line['command'] ?? ''}';
        chatVisible = true;
      default:
        kind = type;
        summary = type;
    }

    return TimelineEventModel.fromJson({
      'id': 'stream-$type-${now.microsecondsSinceEpoch}',
      'conversationId': conversationId.isNotEmpty
          ? conversationId
          : (runMap?['conversationId']?.toString() ?? ''),
      'kind': kind,
      'actor': 'system',
      'summary': summary,
      'createdAt': now.toIso8601String(),
      'runId': runId,
      'payload': line,
      'chatVisible': chatVisible,
    }).toEntity();
  }

  @override
  Future<Result<RunEntity>> applyRun(
    String runId, {
    List<String>? paths,
    bool force = false,
  }) async {
    try {
      final json = await _remote.applyRun(runId, paths: paths, force: force);
      return Success(RunModel.fromJson(json).toEntity());
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<DiffPayloadEntity>> getDiff(String runId) async {
    try {
      final json = await _remote.getRunDiff(runId);
      return Success(DiffPayloadEntity.fromJson(json));
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<Map<String, dynamic>>> getReport(String runId) async {
    try {
      final json = await _remote.getRunReport(runId);
      return Success(json);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<RunEntity>> cancelRun(String runId) async {
    try {
      final json = await _remote.cancelRun(runId);
      final run = json['run'];
      if (run is Map) {
        return Success(
          RunModel.fromJson(Map<String, dynamic>.from(run)).toEntity(),
        );
      }
      final fetched = await _remote.getRun(runId);
      return Success(RunModel.fromJson(fetched).toEntity());
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<void>> retryRun(String runId) async {
    try {
      await for (final _ in _remote.retryRunStream(runId)) {
        // Drain NDJSON until completion.
      }
      return const Success(null);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<void>> moreCycles(
    String runId, {
    required int extraRounds,
  }) async {
    try {
      await for (final _ in _remote.moreCyclesStream(
        runId,
        additionalRounds: extraRounds,
      )) {
        // Drain NDJSON until completion.
      }
      return const Success(null);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }
}
