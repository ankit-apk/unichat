import '../../core/utils/result.dart';
import '../entities/conversation.dart';
import '../entities/agent_profile.dart';
import '../entities/diff.dart';
import '../entities/run.dart';
import '../entities/timeline_event.dart';

/// Parameters for POST /api/runs (NDJSON stream).
class StartRunParams {
  const StartRunParams({
    required this.folder,
    required this.prompt,
    this.conversationId,
    this.title,
    this.mode,
    this.workflowId,
    this.recipeId,
    this.ticketId,
    this.baselineMode,
    this.testCommand,
    this.maxRounds,
    this.autoApply,
    this.autoApprovePermissions,
    this.clarifyFirst,
    this.forceNewSessions = false,
    this.proposer,
    this.reviewer,
  });

  final String folder;
  final String prompt;
  final String? conversationId;
  final String? title;
  final ConversationMode? mode;
  final String? workflowId;

  /// Workflow-first id: builtin.* or custom Team Recipe id.
  final String? recipeId;
  final String? ticketId;
  final String? baselineMode;
  final String? testCommand;
  final int? maxRounds;
  final bool? autoApply;
  final bool? autoApprovePermissions;
  final bool? clarifyFirst;
  final bool forceNewSessions;
  final AgentSelectionEntity? proposer;
  final AgentSelectionEntity? reviewer;
}

/// Port for runs: start (NDJSON), apply, cancel, lookup.
abstract class RunRepository {
  Future<Result<List<RunEntity>>> listRuns({String? conversationId});

  Future<Result<RunEntity>> getRun(String runId);

  /// Opens POST /api/runs and yields parsed timeline events until the stream ends.
  Stream<TimelineEventEntity> startRun(StartRunParams params);

  /// User-triggered second opinion after a read-only proposer response.
  Stream<TimelineEventEntity> reviewRun(
    String runId, {
    AgentSelectionEntity? reviewer,
  });

  /// Mint executor tickets from a completed prose plan.
  Stream<TimelineEventEntity> createTickets(
    String runId, {
    AgentSelectionEntity? proposer,
  });

  /// Apply patch. Empty [paths] means apply-all is forbidden by UI — pass
  /// explicit paths for selective apply, or null for full bundle when allowed.
  Future<Result<RunEntity>> applyRun(
    String runId, {
    List<String>? paths,
    bool force = false,
  });

  Future<Result<RunEntity>> cancelRun(String runId);

  Future<Result<void>> retryRun(String runId);

  Future<Result<void>> moreCycles(String runId, {required int extraRounds});

  Future<Result<DiffPayloadEntity>> getDiff(String runId);

  Future<Result<Map<String, dynamic>>> getReport(String runId);
}
