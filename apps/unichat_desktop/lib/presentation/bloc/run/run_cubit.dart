import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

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
      ];
}

class RunCubit extends Cubit<RunUiState> {
  RunCubit(this._applyRun, this._cancelRun) : super(const RunUiState());

  final ApplyRun _applyRun;
  final CancelRun _cancelRun;

  void reset() => emit(const RunUiState());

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

  void ingestEvent(TimelineEventEntity event) {
    final events = [...state.events, event];
    var phase = state.phase;
    var stageLabel = event.summary.isNotEmpty ? event.summary : state.stageLabel;
    var changeCount = state.changeCount;
    var outcome = state.outcome;
    String? error = state.error;
    var runId = state.runId ?? event.runId;

    final kind = event.kind.toLowerCase();
    final payload = event.payload ?? const <String, dynamic>{};

    if (kind == 'error' || kind == 'failed') {
      phase = RunState.failed;
      outcome = RunOutcome.failed;
      error = event.summary;
      stageLabel = 'Failed';
    } else if (kind == 'cancelled' || kind == 'canceled') {
      phase = RunState.cancelled;
      outcome = RunOutcome.cancelled;
      stageLabel = 'Cancelled';
    } else if (kind == 'awaiting_approval' || kind == 'ready_to_apply') {
      phase = RunState.awaitingApproval;
      outcome = RunOutcome.changesReady;
      stageLabel = 'Ready to apply';
    } else if (kind == 'apply_done' || kind == 'applied') {
      phase = RunState.completed;
      outcome = RunOutcome.applied;
      stageLabel = 'Applied';
    } else if (kind == 'completed' || kind == 'done') {
      final stateStr = payload['state']?.toString();
      final outcomeStr = payload['outcome']?.toString();
      if (stateStr != null) phase = RunStateX.parse(stateStr);
      if (outcomeStr != null) outcome = RunOutcomeX.parse(outcomeStr);
      if (phase == RunState.awaitingApproval ||
          outcome == RunOutcome.changesReady) {
        phase = RunState.awaitingApproval;
        stageLabel = 'Ready to apply';
      } else if (outcome == RunOutcome.applied) {
        phase = RunState.completed;
        stageLabel = 'Applied';
      } else {
        phase = phase.isTerminal ? phase : RunState.completed;
        stageLabel = event.summary.isNotEmpty ? event.summary : 'Done';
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

    if (payload['changeCount'] is num) {
      changeCount = (payload['changeCount'] as num).toInt();
    }
    if (payload['runId'] != null) {
      runId = payload['runId'].toString();
    }

    final castRows = castTimelineFromEvents(
      events,
      running: phase.isRunning,
    );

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
        clearError: error == null,
      ),
    );
  }

  Future<void> apply() async {
    final id = state.runId;
    if (id == null) return;
    emit(
      state.copyWith(
        applying: true,
        clearError: true,
        phase: RunState.applying,
        stageLabel: 'Applying…',
      ),
    );
    final result = await _applyRun(id);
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
}
