import 'package:equatable/equatable.dart';

/// Durable run states — mirrors server RunStateSchema.
enum RunState {
  created,
  baselining,
  isolating,
  editing,
  testing,
  reviewing,
  revising,
  verifying,
  awaitingApproval,
  awaitingMoreCycles,
  awaitingPermission,
  applying,
  verifyingDestination,
  completed,
  failed,
  cancelled,
  quarantined,
}

extension RunStateX on RunState {
  String get apiValue {
    switch (this) {
      case RunState.awaitingApproval:
        return 'awaiting_approval';
      case RunState.awaitingMoreCycles:
        return 'awaiting_more_cycles';
      case RunState.awaitingPermission:
        return 'awaiting_permission';
      case RunState.verifyingDestination:
        return 'verifying_destination';
      default:
        return name;
    }
  }

  bool get isTerminal =>
      this == RunState.completed ||
      this == RunState.failed ||
      this == RunState.cancelled ||
      this == RunState.quarantined;

  bool get isRunning => !isTerminal && this != RunState.created;

  static RunState parse(String? raw) {
    switch (raw) {
      case 'awaiting_approval':
        return RunState.awaitingApproval;
      case 'awaiting_more_cycles':
        return RunState.awaitingMoreCycles;
      case 'awaiting_permission':
        return RunState.awaitingPermission;
      case 'verifying_destination':
        return RunState.verifyingDestination;
      case 'baselining':
        return RunState.baselining;
      case 'isolating':
        return RunState.isolating;
      case 'editing':
        return RunState.editing;
      case 'testing':
        return RunState.testing;
      case 'reviewing':
        return RunState.reviewing;
      case 'revising':
        return RunState.revising;
      case 'verifying':
        return RunState.verifying;
      case 'applying':
        return RunState.applying;
      case 'completed':
        return RunState.completed;
      case 'failed':
        return RunState.failed;
      case 'cancelled':
        return RunState.cancelled;
      case 'quarantined':
        return RunState.quarantined;
      default:
        return RunState.created;
    }
  }
}

/// Accurate run outcome for UX (not overloaded "completed").
enum RunOutcome {
  answered,
  noChanges,
  changesReady,
  applied,
  failed,
  quarantined,
  awaitingMoreCycles,
  awaitingPermission,
  cancelled,
}

extension RunOutcomeX on RunOutcome {
  String get apiValue {
    switch (this) {
      case RunOutcome.noChanges:
        return 'no_changes';
      case RunOutcome.changesReady:
        return 'changes_ready';
      case RunOutcome.awaitingMoreCycles:
        return 'awaiting_more_cycles';
      case RunOutcome.awaitingPermission:
        return 'awaiting_permission';
      default:
        return name;
    }
  }

  static RunOutcome? parse(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    switch (raw) {
      case 'answered':
        return RunOutcome.answered;
      case 'no_changes':
        return RunOutcome.noChanges;
      case 'changes_ready':
        return RunOutcome.changesReady;
      case 'applied':
        return RunOutcome.applied;
      case 'failed':
        return RunOutcome.failed;
      case 'quarantined':
        return RunOutcome.quarantined;
      case 'awaiting_more_cycles':
        return RunOutcome.awaitingMoreCycles;
      case 'awaiting_permission':
        return RunOutcome.awaitingPermission;
      case 'cancelled':
        return RunOutcome.cancelled;
      default:
        return null;
    }
  }
}

/// One orchestrated pipeline run (Grok edit → test → Codex review → apply).
class RunEntity extends Equatable {
  const RunEntity({
    required this.id,
    required this.conversationId,
    required this.state,
    this.outcome,
    required this.prompt,
    required this.destinationRoot,
    this.patchBundlePath,
    this.error,
    this.checkpoint,
    this.taskContext,
  });

  final String id;
  final String conversationId;
  final RunState state;
  final RunOutcome? outcome;
  final String prompt;
  final String destinationRoot;
  final String? patchBundlePath;
  final String? error;

  /// Opaque checkpoint map from the server (stage, changeCount, paths, …).
  final Map<String, dynamic>? checkpoint;

  /// Structured task context for agents / UI.
  final Map<String, dynamic>? taskContext;

  /// Patch entry count from [checkpoint], else 0.
  int get changeCount {
    final raw = checkpoint?['changeCount'];
    if (raw is int) return raw;
    if (raw is num) return raw.toInt();
    return 0;
  }

  bool get hasChanges => changeCount > 0;
  bool get canReviewResponse =>
      state == RunState.completed &&
      (checkpoint?['reviewAvailable'] == true ||
          (checkpoint?['lastEditorText'] is String &&
              (checkpoint?['lastEditorText'] as String).trim().isNotEmpty &&
              (taskContext?['mode'] == 'ask' ||
                  taskContext?['mode'] == 'plan' ||
                  taskContext?['mode'] == 'tickets')));
  bool get canCreateTickets =>
      state == RunState.completed &&
      taskContext?['mode'] == 'plan' &&
      checkpoint?['lastEditorText'] is String &&
      (checkpoint?['lastEditorText'] as String).trim().isNotEmpty;
  bool get canExecuteTickets => checkpoint?['ticketsReady'] == true;
  bool get canApply =>
      state == RunState.awaitingApproval &&
      (outcome == RunOutcome.changesReady || hasChanges);

  RunEntity copyWith({
    String? id,
    String? conversationId,
    RunState? state,
    RunOutcome? outcome,
    String? prompt,
    String? destinationRoot,
    String? patchBundlePath,
    String? error,
    Map<String, dynamic>? checkpoint,
    Map<String, dynamic>? taskContext,
  }) {
    return RunEntity(
      id: id ?? this.id,
      conversationId: conversationId ?? this.conversationId,
      state: state ?? this.state,
      outcome: outcome ?? this.outcome,
      prompt: prompt ?? this.prompt,
      destinationRoot: destinationRoot ?? this.destinationRoot,
      patchBundlePath: patchBundlePath ?? this.patchBundlePath,
      error: error ?? this.error,
      checkpoint: checkpoint ?? this.checkpoint,
      taskContext: taskContext ?? this.taskContext,
    );
  }

  @override
  List<Object?> get props => [
    id,
    conversationId,
    state,
    outcome,
    prompt,
    destinationRoot,
    patchBundlePath,
    error,
    checkpoint,
    taskContext,
  ];
}
