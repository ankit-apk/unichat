import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../domain/entities/conversation.dart';
import '../../../domain/entities/plan.dart';
import '../../../domain/entities/timeline_event.dart';
import '../../../domain/repositories/conversation_repository.dart';
import '../../../domain/repositories/run_repository.dart';
import '../../../domain/usecases/start_run.dart';
import '../run/run_cubit.dart';
import '../settings/settings_cubit.dart';

class TicketsUiState extends Equatable {
  const TicketsUiState({
    this.conversationId,
    this.folder = '',
    this.plan,
    this.loading = false,
    this.approving = false,
    this.executing = false,
    this.error,
  });

  final String? conversationId;
  final String folder;
  final ConversationPlanEntity? plan;
  final bool loading;
  final bool approving;
  final bool executing;
  final String? error;

  bool get hasTickets => (plan?.tickets.isNotEmpty ?? false);

  List<PlanTicketEntity> ticketsFor(TicketStatus status) =>
      plan?.tickets.where((t) => t.status == status).toList() ?? const [];

  PlanTicketEntity? get nextQueued {
    final tickets = plan?.tickets;
    if (tickets == null) return null;
    for (final t in tickets) {
      if (t.status == TicketStatus.queued) return t;
    }
    return null;
  }

  TicketsUiState copyWith({
    String? conversationId,
    String? folder,
    ConversationPlanEntity? plan,
    bool? loading,
    bool? approving,
    bool? executing,
    String? error,
    bool clearConversation = false,
    bool clearPlan = false,
    bool clearError = false,
  }) {
    return TicketsUiState(
      conversationId: clearConversation
          ? null
          : (conversationId ?? this.conversationId),
      folder: folder ?? this.folder,
      plan: clearPlan ? null : (plan ?? this.plan),
      loading: loading ?? this.loading,
      approving: approving ?? this.approving,
      executing: executing ?? this.executing,
      error: clearError ? null : (error ?? this.error),
    );
  }

  @override
  List<Object?> get props => [
    conversationId,
    folder,
    plan,
    loading,
    approving,
    executing,
    error,
  ];
}

class TicketsCubit extends Cubit<TicketsUiState> {
  TicketsCubit(
    this._conversations,
    this._startRun,
    this._runCubit,
    this._settingsCubit,
  ) : super(const TicketsUiState());

  final ConversationRepository _conversations;
  final StartRun _startRun;
  final RunCubit _runCubit;
  final SettingsCubit _settingsCubit;

  StreamSubscription? _runSub;

  /// Load plan for a conversation (or clear when [conversation] is null).
  Future<void> load(ConversationEntity? conversation) async {
    await _runSub?.cancel();
    _runSub = null;
    if (conversation == null) {
      emit(const TicketsUiState());
      return;
    }

    // Seed from list payload immediately if tickets already present.
    emit(
      state.copyWith(
        conversationId: conversation.id,
        folder: conversation.folder,
        plan: conversation.plan,
        loading: true,
        clearError: true,
      ),
    );

    final result = await _conversations.getConversation(conversation.id);
    result.fold(
      (f) {
        // Keep seeded plan if detail fetch fails.
        emit(
          state.copyWith(
            loading: false,
            error: conversation.plan?.tickets.isNotEmpty == true
                ? null
                : f.message,
          ),
        );
      },
      (full) {
        emit(
          state.copyWith(
            conversationId: full.id,
            folder: full.folder,
            plan: full.plan ?? conversation.plan,
            loading: false,
            clearError: true,
            clearPlan: full.plan == null && conversation.plan == null,
          ),
        );
      },
    );
  }

  /// Apply plan snapshot from list/timeline without a network round-trip.
  void applyPlan(ConversationPlanEntity? plan, {String? conversationId}) {
    emit(
      state.copyWith(
        conversationId: conversationId ?? state.conversationId,
        plan: plan,
        clearPlan: plan == null,
        clearError: true,
      ),
    );
  }

  Future<void> approvePlan({String action = 'approve'}) async {
    final cid = state.conversationId;
    if (cid == null || state.approving) return;

    emit(state.copyWith(approving: true, clearError: true));
    final result = await _conversations.approvePlan(
      conversationId: cid,
      action: action,
    );
    result.fold(
      (f) => emit(state.copyWith(approving: false, error: f.message)),
      (plan) =>
          emit(state.copyWith(approving: false, plan: plan, clearError: true)),
    );
  }

  /// Start an Execute run for the next queued ticket (or generic next-ticket prompt).
  Future<void> executeNext() async {
    if (state.executing) return;
    final cid = state.conversationId;
    if (cid == null) {
      emit(state.copyWith(error: 'No conversation selected'));
      return;
    }

    final folder = state.folder.isNotEmpty
        ? state.folder
        : _settingsCubit.state.settings.defaultFolder;
    if (folder.isEmpty) {
      emit(state.copyWith(error: 'Set a project folder first'));
      return;
    }

    final next = state.nextQueued;
    final prompt = next != null
        ? 'Execute ticket ${next.id}: ${next.title}'
        : 'Execute the next queued ticket from the board.';

    emit(state.copyWith(executing: true, folder: folder, clearError: true));
    await _runSub?.cancel();
    _runCubit.reset();

    final stream = _startRun(
      StartRunParams(
        folder: folder,
        prompt: prompt,
        conversationId: cid,
        mode: ConversationMode.execute,
        ticketId: next?.id,
      ),
    );

    _runSub = stream.listen(
      (event) {
        if (event.runId != null && _runCubit.state.runId == null) {
          _runCubit.bindRun(
            runId: event.runId!,
            conversationId: event.conversationId.isNotEmpty
                ? event.conversationId
                : cid,
          );
        }
        _runCubit.ingestEvent(event);
        ingestTimelineEvent(event);
      },
      onError: (Object e) {
        emit(state.copyWith(executing: false, error: e.toString()));
      },
      onDone: () async {
        emit(state.copyWith(executing: false));
        // Reload conversation plan after execute (ticket status may change).
        final result = await _conversations.getConversation(cid);
        result.fold((_) {}, (full) {
          if (full.plan != null) {
            emit(state.copyWith(plan: full.plan, clearError: true));
          }
        });
      },
      cancelOnError: false,
    );
  }

  /// Parse plan_ready timeline events into the board (best-effort).
  void ingestTimelineEvent(TimelineEventEntity event) {
    if (event.kind != 'plan_ready' && event.kind != 'plan') return;
    final payload = event.payload;
    if (payload == null) return;
    final raw = payload['plan'] ?? payload['conversationPlan'];
    if (raw is! Map) return;
    try {
      // Reuse conversation model path via PlanModel-like fields.
      final map = Map<String, dynamic>.from(raw);
      final ticketsRaw = map['tickets'];
      final tickets = <PlanTicketEntity>[];
      if (ticketsRaw is List) {
        for (final t in ticketsRaw) {
          if (t is! Map) continue;
          final m = Map<String, dynamic>.from(t);
          tickets.add(
            PlanTicketEntity(
              id: m['id']?.toString() ?? '',
              title: m['title']?.toString() ?? '',
              description:
                  m['description']?.toString() ?? m['detail']?.toString() ?? '',
              status: TicketStatusX.parse(m['status']?.toString()),
              owner: m['owner']?.toString(),
              activity: m['activity']?.toString(),
              runId: m['runId']?.toString(),
              dependsOn: [
                if (m['dependsOn'] is List)
                  for (final d in m['dependsOn'] as List) d.toString(),
                if (m['depends_on'] is List)
                  for (final d in m['depends_on'] as List) d.toString(),
              ],
              yields: m['yields']?.toString(),
              execution: m['execution'] is Map
                  ? Map<String, dynamic>.from(m['execution'] as Map)
                  : null,
            ),
          );
        }
      }
      if (tickets.isEmpty && state.plan == null) return;
      final now = DateTime.now();
      final plan = ConversationPlanEntity(
        goals: state.plan?.goals ?? const [],
        risks: state.plan?.risks ?? const [],
        steps: state.plan?.steps ?? const [],
        openQuestions: state.plan?.openQuestions ?? const [],
        tickets: tickets.isNotEmpty
            ? tickets
            : (state.plan?.tickets ?? const []),
        rawText:
            map['rawText']?.toString() ??
            map['summary']?.toString() ??
            state.plan?.rawText ??
            '',
        createdAt: state.plan?.createdAt ?? now,
        updatedAt: now,
        activeTicketId:
            map['activeTicketId']?.toString() ?? state.plan?.activeTicketId,
        reviewNotes: map['reviewNotes']?.toString() ?? state.plan?.reviewNotes,
        approvalStatus: PlanApprovalStatusX.parse(
          map['approvalStatus']?.toString() ??
              state.plan?.approvalStatus.apiValue,
        ),
        approvedAt: state.plan?.approvedAt,
      );
      emit(state.copyWith(plan: plan, clearError: true));
    } catch (_) {}
  }

  @override
  Future<void> close() async {
    await _runSub?.cancel();
    return super.close();
  }
}
