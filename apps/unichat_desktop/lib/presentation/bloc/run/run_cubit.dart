import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/services/desktop_notifications.dart';
import '../../../domain/entities/cast_row.dart';
import '../../../domain/entities/run.dart';
import '../../../domain/entities/safety_state.dart';
import '../../../domain/entities/timeline_event.dart';
import '../../../domain/usecases/apply_run.dart';
import '../../../domain/usecases/cancel_run.dart';

class RunUiState extends Equatable {
  const RunUiState({
    this.runId,
    this.conversationId,
    this.phase = RunState.created,
    this.outcome,
    this.changeCount = 0,
    this.stageLabel,
    this.castRows = const [],
    this.events = const [],
    this.applying = false,
    this.error,
    this.canReviewResponse = false,
    this.canCreateTickets = false,
    this.canExecuteTickets = false,
  });

  final String? runId;
  final String? conversationId;
  final RunState phase;
  final RunOutcome? outcome;
  final int changeCount;
  final String? stageLabel;
  final List<CastTimelineRow> castRows;
  final List<TimelineEventEntity> events;
  final bool applying;
  final String? error;
  final bool canReviewResponse;
  final bool canCreateTickets;
  final bool canExecuteTickets;

  bool get isActive => phase.isRunning;
  bool get canApply =>
      phase == RunState.awaitingApproval &&
      (outcome == RunOutcome.changesReady || changeCount > 0);

  SafetyState get safety {
    if (phase == RunState.awaitingApproval && canApply) {
      return SafetyState.readyToApply;
    }
    if (phase == RunState.awaitingApproval ||
        phase == RunState.awaitingMoreCycles ||
        phase == RunState.awaitingPermission) {
      return SafetyState.paused;
    }
    if (phase.isRunning || phase == RunState.applying) {
      return SafetyState.workingInIsolation;
    }
    if (outcome == RunOutcome.applied ||
        (phase == RunState.completed && outcome == RunOutcome.applied)) {
      return SafetyState.applied;
    }
    if (phase == RunState.failed || phase == RunState.quarantined) {
      return SafetyState.needsAttention;
    }
    if (phase == RunState.completed || phase == RunState.cancelled) {
      return SafetyState.ready;
    }
    return SafetyState.ready;
  }

  RunUiState copyWith({
    String? runId,
    String? conversationId,
    RunState? phase,
    RunOutcome? outcome,
    int? changeCount,
    String? stageLabel,
    List<CastTimelineRow>? castRows,
    List<TimelineEventEntity>? events,
    bool? applying,
    String? error,
    bool clearError = false,
    bool? canReviewResponse,
    bool? canCreateTickets,
    bool? canExecuteTickets,
  }) {
    return RunUiState(
      runId: runId ?? this.runId,
      conversationId: conversationId ?? this.conversationId,
      phase: phase ?? this.phase,
      outcome: outcome ?? this.outcome,
      changeCount: changeCount ?? this.changeCount,
      stageLabel: stageLabel ?? this.stageLabel,
      castRows: castRows ?? this.castRows,
      events: events ?? this.events,
      applying: applying ?? this.applying,
      error: clearError ? null : (error ?? this.error),
      canReviewResponse: canReviewResponse ?? this.canReviewResponse,
      canCreateTickets: canCreateTickets ?? this.canCreateTickets,
      canExecuteTickets: canExecuteTickets ?? this.canExecuteTickets,
    );
  }

  @override
  List<Object?> get props => [
    runId,
    conversationId,
    phase,
    outcome,
    changeCount,
    stageLabel,
    castRows,
    events,
    applying,
    error,
    canReviewResponse,
    canCreateTickets,
    canExecuteTickets,
  ];
}

class RunCubit extends Cubit<RunUiState> {
  RunCubit(
    this._applyRun,
    this._cancelRun, {
    DesktopNotifications? notifications,
  }) : _notifications = notifications ?? DesktopNotifications.noop,
       super(const RunUiState());

  final ApplyRun _applyRun;
  final CancelRun _cancelRun;
  final DesktopNotifications _notifications;

  /// Dedup notifications within a single run.
  final Set<String> _notifiedKinds = {};

  void reset() {
    _notifiedKinds.clear();
    emit(const RunUiState());
  }

  void bindRun({required String runId, String? conversationId}) {
    emit(
      state.copyWith(
        runId: runId,
        conversationId: conversationId,
        phase: RunState.isolating,
        stageLabel: 'Starting…',
        clearError: true,
      ),
    );
  }

  void hydrate(RunEntity run) {
    emit(
      RunUiState(
        runId: run.id,
        conversationId: run.conversationId,
        phase: run.state,
        outcome: run.outcome,
        changeCount: run.changeCount,
        stageLabel: run.canReviewResponse
            ? 'Proposer finished'
            : run.canApply
            ? 'Ready to apply'
            : run.outcome == RunOutcome.applied
            ? 'Applied'
            : run.state == RunState.completed
            ? 'Complete'
            : run.state.apiValue,
        canReviewResponse: run.canReviewResponse,
        canCreateTickets: run.canCreateTickets,
        canExecuteTickets: run.canExecuteTickets,
        error: run.error,
      ),
    );
  }

  /// An optional prose review must never turn the already-completed proposer
  /// response into a failed run. Keep the action retryable.
  void markResponseReviewFailed(String message) {
    emit(
      state.copyWith(
        phase: RunState.completed,
        outcome: state.outcome ?? RunOutcome.answered,
        stageLabel: 'Review failed — proposer response kept',
        error: message,
        canReviewResponse: true,
      ),
    );
  }

  void ingestEvent(TimelineEventEntity event) {
    final events = [...state.events, event];
    var phase = state.phase;
    var stageLabel = event.summary.isNotEmpty
        ? event.summary
        : state.stageLabel;
    var changeCount = state.changeCount;
    var outcome = state.outcome;
    String? error = state.error;
    var runId = state.runId ?? event.runId;
    var canReviewResponse = state.canReviewResponse;
    var canCreateTickets = state.canCreateTickets;
    var canExecuteTickets = state.canExecuteTickets;

    final kind = event.kind.toLowerCase();
    final payload = event.payload ?? const <String, dynamic>{};
    final nestedRunRaw = payload['run'];
    final nestedRun = nestedRunRaw is Map
        ? Map<String, dynamic>.from(nestedRunRaw)
        : null;
    final nestedCheckpointRaw = nestedRun?['checkpoint'];
    final nestedCheckpoint = nestedCheckpointRaw is Map
        ? Map<String, dynamic>.from(nestedCheckpointRaw)
        : null;

    // Prefer payload counters before phase-driven notifications.
    if (payload['changeCount'] is num) {
      changeCount = (payload['changeCount'] as num).toInt();
    }
    if (payload['runId'] != null) {
      runId = payload['runId'].toString();
    }

    if (kind == 'error' || kind == 'failed') {
      phase = RunState.failed;
      outcome = RunOutcome.failed;
      error = event.summary;
      stageLabel = 'Failed';
      _notifyOnce('failed', () {
        unawaited(
          _notifications.notifyFailed(
            detail: event.summary.isNotEmpty ? event.summary : null,
          ),
        );
      });
    } else if (kind == 'cancelled' || kind == 'canceled') {
      phase = RunState.cancelled;
      outcome = RunOutcome.cancelled;
      stageLabel = 'Cancelled';
    } else if (kind == 'permission' || kind == 'awaiting_permission') {
      phase = RunState.awaitingPermission;
      stageLabel = event.summary.isNotEmpty
          ? event.summary
          : 'Waiting for permission';
    } else if (kind == 'awaiting_approval' || kind == 'ready_to_apply') {
      phase = RunState.awaitingApproval;
      outcome = RunOutcome.changesReady;
      stageLabel = 'Ready to apply';
      _notifyOnce('ready_to_apply', () {
        unawaited(
          _notifications.notifyReadyToApply(
            detail: changeCount > 0
                ? '$changeCount change(s) ready to apply'
                : event.summary.isNotEmpty
                ? event.summary
                : null,
          ),
        );
      });
    } else if (kind == 'apply_done' || kind == 'applied') {
      phase = RunState.completed;
      outcome = RunOutcome.applied;
      stageLabel = 'Applied';
    } else if (kind == 'completed' || kind == 'done' || kind == 'run_done') {
      final stateStr =
          nestedRun?['state']?.toString() ?? payload['state']?.toString();
      final outcomeStr =
          nestedRun?['outcome']?.toString() ?? payload['outcome']?.toString();
      runId = nestedRun?['id']?.toString() ?? runId;
      final nestedCount = nestedCheckpoint?['changeCount'];
      if (nestedCount is num) changeCount = nestedCount.toInt();
      canReviewResponse = nestedCheckpoint?['reviewAvailable'] == true ||
          (nestedCheckpoint?['lastEditorText'] is String &&
              (nestedCheckpoint?['lastEditorText'] as String)
                  .trim()
                  .isNotEmpty);
      canCreateTickets = nestedCheckpoint?['ticketsAvailable'] == true;
      canExecuteTickets = nestedCheckpoint?['ticketsReady'] == true;
      if (stateStr != null) phase = RunStateX.parse(stateStr);
      if (outcomeStr != null) outcome = RunOutcomeX.parse(outcomeStr);
      if (phase == RunState.awaitingApproval ||
          outcome == RunOutcome.changesReady) {
        phase = RunState.awaitingApproval;
        stageLabel = 'Ready to apply';
        _notifyOnce('ready_to_apply', () {
          unawaited(_notifications.notifyReadyToApply());
        });
      } else if (outcome == RunOutcome.applied) {
        phase = RunState.completed;
        stageLabel = 'Applied';
      } else {
        phase = phase.isTerminal ? phase : RunState.completed;
        stageLabel = event.summary.isNotEmpty ? event.summary : 'Done';
      }
    } else if (kind == 'review_start') {
      phase = RunState.reviewing;
      stageLabel = 'Reviewer is reading…';
    } else if (kind == 'review_reply' || kind == 'review_done') {
      phase = RunState.completed;
      outcome = outcome ?? RunOutcome.answered;
      canReviewResponse = true;
      stageLabel = 'Reviewed';
    } else if (kind == 'plan_ready') {
      canCreateTickets = true;
      final plan = payload['plan'];
      if (plan is Map) {
        final tickets = plan['tickets'];
        if (tickets is List) {
          canExecuteTickets = tickets.any(
            (item) => item is Map && item['execution'] is Map,
          );
        }
      }
    } else if (kind == 'stage' ||
        kind == 'progress' ||
        kind == 'live-stage' ||
        kind == 'baselining' ||
        kind == 'isolating' ||
        kind == 'editing' ||
        kind == 'testing' ||
        kind == 'reviewing' ||
        kind == 'revising' ||
        kind == 'verifying') {
      phase = RunStateX.parse(kind);
      if (!phase.isRunning && phase == RunState.created) {
        phase = RunState.editing;
      }
    } else if (event.runId != null && !phase.isTerminal) {
      if (phase == RunState.created) phase = RunState.editing;
    }

    final castRows = castTimelineFromEvents(events, running: phase.isRunning);

    emit(
      state.copyWith(
        runId: runId,
        phase: phase,
        outcome: outcome,
        changeCount: changeCount,
        stageLabel: stageLabel,
        castRows: castRows,
        events: events,
        error: error,
        canReviewResponse: canReviewResponse,
        canCreateTickets: canCreateTickets,
        canExecuteTickets: canExecuteTickets,
        clearError: error == null,
      ),
    );
  }

  /// Public run id for navigation (e.g. Diff Inspector).
  String? get runId => state.runId;

  /// Reflect a successful apply performed outside this cubit (e.g. Diff page).
  void markApplied({RunOutcome? outcome, int? changeCount}) {
    emit(
      state.copyWith(
        applying: false,
        clearError: true,
        phase: RunState.completed,
        outcome: outcome ?? RunOutcome.applied,
        changeCount: changeCount ?? state.changeCount,
        stageLabel: 'Applied',
      ),
    );
  }

  Future<void> apply({List<String>? paths, bool force = false}) async {
    final id = state.runId;
    if (id == null) return;
    // Empty selective list is rejected by ApplyRun — never treat as apply-all.
    if (paths != null && paths.isEmpty) {
      emit(state.copyWith(error: 'Select at least one file to apply'));
      return;
    }
    emit(
      state.copyWith(
        applying: true,
        clearError: true,
        phase: RunState.applying,
        stageLabel: 'Applying…',
      ),
    );
    final result = await _applyRun(id, paths: paths, force: force);
    result.fold(
      (f) => emit(
        state.copyWith(
          applying: false,
          error: f.message,
          phase: RunState.awaitingApproval,
          stageLabel: 'Ready to apply',
        ),
      ),
      (run) => emit(
        state.copyWith(
          applying: false,
          clearError: true,
          phase: run.state,
          outcome: run.outcome ?? RunOutcome.applied,
          changeCount: run.changeCount,
          stageLabel: 'Applied',
        ),
      ),
    );
  }

  Future<void> cancel() async {
    final id = state.runId;
    if (id == null) {
      emit(
        state.copyWith(
          phase: RunState.cancelled,
          outcome: RunOutcome.cancelled,
          stageLabel: 'Cancelled',
        ),
      );
      return;
    }
    final result = await _cancelRun(id);
    result.fold(
      (f) => emit(state.copyWith(error: f.message)),
      (run) => emit(
        state.copyWith(
          clearError: true,
          phase: run.state,
          outcome: run.outcome ?? RunOutcome.cancelled,
          stageLabel: 'Cancelled',
        ),
      ),
    );
  }

  void _notifyOnce(String key, void Function() fire) {
    if (_notifiedKinds.contains(key)) return;
    _notifiedKinds.add(key);
    fire();
  }
}
