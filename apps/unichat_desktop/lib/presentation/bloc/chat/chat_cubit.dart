import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../domain/entities/conversation.dart';
import '../../../domain/entities/agent_profile.dart';
import '../../../domain/entities/safety_state.dart';
import '../../../domain/entities/timeline_event.dart';
import '../../../domain/entities/workflow.dart';
import '../../../domain/repositories/run_repository.dart';
import '../../../domain/usecases/get_timeline.dart';
import '../../../domain/usecases/recipe_cast_line.dart';
import '../../../domain/usecases/start_run.dart';
import '../../../domain/usecases/create_tickets_from_plan.dart';
import '../../../domain/usecases/review_run_response.dart';
import '../../../domain/usecases/list_runs.dart';
import '../permission/permission_cubit.dart';
import '../run/run_cubit.dart';
import '../settings/settings_cubit.dart';
import '../tickets/tickets_cubit.dart';

class ChatState extends Equatable {
  const ChatState({
    this.conversationId,
    this.folder = '',
    this.messages = const [],
    this.composerText = '',
    this.mode = ConversationMode.ask,
    this.workflowId,
    this.recipeId = 'builtin.quick_qa',
    this.loading = false,
    this.sending = false,
    this.error,
    this.proposer,
    this.reviewer,
  });

  final String? conversationId;
  final String folder;
  final List<TimelineEventEntity> messages;
  final String composerText;
  final ConversationMode mode;
  final String? workflowId;

  /// Workflow-first selection (builtin.* or custom recipe id).
  final String recipeId;
  final bool loading;
  final bool sending;
  final String? error;
  final AgentSelectionEntity? proposer;
  final AgentSelectionEntity? reviewer;

  ChatState copyWith({
    String? conversationId,
    String? folder,
    List<TimelineEventEntity>? messages,
    String? composerText,
    ConversationMode? mode,
    String? workflowId,
    String? recipeId,
    bool? loading,
    bool? sending,
    String? error,
    bool clearConversation = false,
    bool clearWorkflow = false,
    bool clearError = false,
    AgentSelectionEntity? proposer,
    AgentSelectionEntity? reviewer,
    bool clearReviewer = false,
  }) {
    return ChatState(
      conversationId: clearConversation
          ? null
          : (conversationId ?? this.conversationId),
      folder: folder ?? this.folder,
      messages: messages ?? this.messages,
      composerText: composerText ?? this.composerText,
      mode: mode ?? this.mode,
      workflowId: clearWorkflow ? null : (workflowId ?? this.workflowId),
      recipeId: recipeId ?? this.recipeId,
      loading: loading ?? this.loading,
      sending: sending ?? this.sending,
      error: clearError ? null : (error ?? this.error),
      proposer: proposer ?? this.proposer,
      reviewer: clearReviewer ? null : (reviewer ?? this.reviewer),
    );
  }

  @override
  List<Object?> get props => [
    conversationId,
    folder,
    messages,
    composerText,
    mode,
    workflowId,
    recipeId,
    loading,
    sending,
    error,
    proposer,
    reviewer,
  ];
}

class ChatCubit extends Cubit<ChatState> {
  ChatCubit(
    this._getTimeline,
    this._startRun,
    this._reviewRunResponse,
    this._createTicketsFromPlan,
    this._listRuns,
    this._runCubit,
    this._settingsCubit,
    this._permissionCubit,
    this._ticketsCubit,
  ) : super(const ChatState());

  final GetTimeline _getTimeline;
  final StartRun _startRun;
  final ReviewRunResponse _reviewRunResponse;
  final CreateTicketsFromPlan _createTicketsFromPlan;
  final ListRuns _listRuns;
  final RunCubit _runCubit;
  final SettingsCubit _settingsCubit;
  final PermissionCubit _permissionCubit;
  final TicketsCubit _ticketsCubit;

  StreamSubscription? _runSub;

  AgentSelectionEntity _defaultSeat(String agentId) {
    AgentProfileEntity? profile;
    for (final agent in _settingsCubit.state.settings.agents) {
      if (agent.id == agentId && agent.enabled) {
        profile = agent;
        break;
      }
    }
    final configured = profile?.configDefaults['model']?.toString();
    final catalogDefault = profile?.defaultModel;
    final models = profile?.models ?? const [];
    String? model = configured;
    if (model == null ||
        model.isEmpty ||
        (models.isNotEmpty && !models.any((m) => m.id == model))) {
      model = catalogDefault ?? model;
    } else if (catalogDefault != null &&
        catalogDefault.isNotEmpty &&
        models.any((m) => m.id == catalogDefault)) {
      model = catalogDefault;
    }
    return AgentSelectionEntity(
      agentId: profile?.id ?? agentId,
      model: model,
    );
  }

  AgentSelectionEntity _withModelDefault(AgentSelectionEntity selection) {
    if (selection.model != null && selection.model!.isNotEmpty) {
      return selection;
    }
    return _defaultSeat(selection.agentId);
  }

  AgentSelectionEntity get proposerSelection => _withModelDefault(
    state.proposer ?? _defaultSeat(_settingsCubit.state.settings.editorAgentId),
  );

  AgentSelectionEntity? get _defaultReviewerSelection {
    final settings = _settingsCubit.state.settings;
    final configured = settings.reviewerAgentId;
    if (configured != null) return _defaultSeat(configured);
    for (final agent in settings.agents) {
      if (agent.enabled) return _defaultSeat(agent.id);
    }
    return null;
  }

  AgentSelectionEntity? get reviewerSelection {
    if (state.reviewer != null) return _withModelDefault(state.reviewer!);
    return _defaultReviewerSelection;
  }

  SafetyState safetyLabel(RunUiState runState) {
    if (runState.runId != null) return runState.safety;
    return switch (state.mode.canonical) {
      ConversationMode.ask ||
      ConversationMode.plan ||
      ConversationMode.tickets => SafetyState.readOnly,
      _ => SafetyState.ready,
    };
  }

  WorkflowEntity? get selectedWorkflow {
    final id = state.workflowId;
    if (id == null) return null;
    for (final w in _settingsCubit.state.workflows) {
      if (w.id == id) return w;
    }
    return null;
  }

  List<String> get castStripLabels {
    final wf = selectedWorkflow;
    if (wf == null) return const [];
    final line = recipeCastLine(wf, _settingsCubit.state.personas);
    if (line.isEmpty) return const [];
    return line.split(' → ').map((s) => s.trim()).toList();
  }

  Future<void> openConversation(ConversationEntity? conversation) async {
    await _runSub?.cancel();
    _runSub = null;
    _permissionCubit.stopPolling();
    _permissionCubit.clear();
    if (conversation == null) {
      emit(
        ChatState(
          proposer: _defaultSeat(_settingsCubit.state.settings.editorAgentId),
          reviewer: _defaultReviewerSelection,
        ),
      );
      _runCubit.reset();
      return;
    }
    final openedMode = conversation.mode.canonical;
    _runCubit.reset();
    final openedRecipe = switch (openedMode) {
      ConversationMode.plan => 'builtin.plan_change',
      ConversationMode.execute => 'builtin.ship_carefully',
      _ => 'builtin.quick_qa',
    };
    emit(
      state.copyWith(
        conversationId: conversation.id,
        folder: conversation.folder,
        mode: openedMode,
        recipeId: openedRecipe,
        messages: const [],
        loading: true,
        clearError: true,
        clearWorkflow: true,
        proposer:
            conversation.proposer ??
            _defaultSeat(_settingsCubit.state.settings.editorAgentId),
        reviewer: conversation.reviewer ?? _defaultReviewerSelection,
      ),
    );
    final result = await _getTimeline(conversation.id);
    result.fold((f) => emit(state.copyWith(loading: false, error: f.message)), (
      events,
    ) {
      final visible = events
          .where(isChatTranscriptEvent)
          .toList(growable: false);
      emit(state.copyWith(messages: visible, loading: false, clearError: true));
    });
    final runs = await _listRuns(conversationId: conversation.id);
    runs.fold((_) {}, (items) {
      if (items.isNotEmpty) _runCubit.hydrate(items.first);
    });
  }

  void setComposerText(String text) => emit(state.copyWith(composerText: text));

  void setMode(ConversationMode mode) {
    final canonical = mode.canonical;
    final recipeId = switch (canonical) {
      ConversationMode.plan => 'builtin.plan_change',
      ConversationMode.execute => 'builtin.ship_carefully',
      ConversationMode.workflow => state.workflowId ?? 'builtin.quick_qa',
      _ => 'builtin.quick_qa',
    };
    emit(
      state.copyWith(
        mode: canonical,
        recipeId: recipeId,
        clearWorkflow: canonical != ConversationMode.workflow,
      ),
    );
  }

  void setWorkflowId(String? id) {
    if (id == null || id.startsWith('builtin.')) {
      final recipe = id ?? 'builtin.quick_qa';
      final mode = switch (recipe) {
        'builtin.plan_change' => ConversationMode.plan,
        'builtin.ship_carefully' => ConversationMode.execute,
        _ => ConversationMode.ask,
      };
      emit(state.copyWith(clearWorkflow: true, mode: mode, recipeId: recipe));
    } else {
      emit(
        state.copyWith(
          workflowId: id,
          mode: ConversationMode.workflow,
          recipeId: id,
        ),
      );
    }
  }

  void setRecipeId(String id) =>
      setWorkflowId(id.startsWith('builtin.') ? id : id);

  void setFolder(String folder) => emit(state.copyWith(folder: folder));

  void setProposer(AgentSelectionEntity selection) =>
      emit(state.copyWith(proposer: selection));

  void setReviewer(AgentSelectionEntity selection) =>
      emit(state.copyWith(reviewer: selection));

  Future<void> send() async {
    final text = state.composerText.trim();
    if (text.isEmpty || state.sending) return;

    final folder = state.folder.isNotEmpty
        ? state.folder
        : _settingsCubit.state.settings.defaultFolder;
    if (folder.isEmpty) {
      emit(
        state.copyWith(error: 'Set a project folder in Settings or New chat.'),
      );
      return;
    }

    final userMsg = TimelineEventEntity(
      id: 'local-${DateTime.now().millisecondsSinceEpoch}',
      conversationId: state.conversationId ?? '',
      kind: 'user_prompt',
      actor: TimelineActor.user,
      summary: text,
      createdAt: DateTime.now(),
    );

    emit(
      state.copyWith(
        messages: [...state.messages, userMsg],
        composerText: '',
        sending: true,
        folder: folder,
        clearError: true,
      ),
    );

    _runCubit.reset();
    _permissionCubit.clear();
    await _runSub?.cancel();

    final recipeId = state.recipeId;
    final customWorkflow = recipeId.startsWith('builtin.')
        ? null
        : (state.workflowId ?? recipeId);
    final stream = _startRun(
      StartRunParams(
        folder: folder,
        prompt: text,
        conversationId: state.conversationId,
        mode: state.mode == ConversationMode.plan
            ? ConversationMode.plan
            : ConversationMode.ask,
        recipeId: customWorkflow,
        workflowId: customWorkflow,
        proposer: proposerSelection,
        reviewer: reviewerSelection,
        clarifyFirst: _settingsCubit.state.settings.clarifyFirst,
      ),
    );

    // Poll pending permissions while the run stream is active.
    _permissionCubit.startPolling(conversationId: state.conversationId);

    _runSub = stream.listen(
      (event) {
        if (event.runId != null && _runCubit.state.runId == null) {
          _runCubit.bindRun(
            runId: event.runId!,
            conversationId: event.conversationId.isNotEmpty
                ? event.conversationId
                : state.conversationId,
          );
        }
        _runCubit.ingestEvent(event);

        // Forward permission stream events to PermissionCubit.
        final kind = event.kind.toLowerCase();
        if (kind == 'permission' || kind == 'awaiting_permission') {
          _permissionCubit.ingestEvent(event);
        }
        if (kind == 'plan_ready' || kind == 'plan') {
          _ticketsCubit.ingestTimelineEvent(event);
        }

        // Chat transcript: final_reply, user, failures — not process steps.
        // (Bugfix: old filter only allowed system/orchestrator actors, so
        // final_reply from grok/codex never appeared.)
        if (isChatTranscriptEvent(event) &&
            event.kind.toLowerCase() != 'user_prompt' &&
            event.kind.toLowerCase() != 'user_message') {
          final already = state.messages.any((m) => m.id == event.id);
          if (!already) {
            emit(state.copyWith(messages: [...state.messages, event]));
          }
        }

        if (event.conversationId.isNotEmpty && state.conversationId == null) {
          emit(state.copyWith(conversationId: event.conversationId));
          // Re-scope permission poll once conversation id is known.
          _permissionCubit.startPolling(conversationId: event.conversationId);
        }
      },
      onError: (Object e) {
        _permissionCubit.stopPolling();
        emit(state.copyWith(sending: false, error: e.toString()));
      },
      onDone: () async {
        _permissionCubit.stopPolling();
        emit(state.copyWith(sending: false));
        // Reload persisted timeline so final_reply / fullText are complete.
        final cid = state.conversationId;
        if (cid == null || cid.isEmpty) return;
        final result = await _getTimeline(cid);
        result.fold((_) {}, (events) {
          final visible = events
              .where(isChatTranscriptEvent)
              .toList(growable: false);
          if (visible.isNotEmpty) {
            emit(state.copyWith(messages: visible, sending: false));
          }
        });
      },
      cancelOnError: false,
    );
  }

  Future<void> reviewResponse(
    String runId, {
    AgentSelectionEntity? reviewer,
  }) async {
    if (state.sending) return;
    final selected = reviewer ?? reviewerSelection;
    if (selected == null) {
      emit(state.copyWith(error: 'Choose a reviewer model first.'));
      return;
    }
    emit(state.copyWith(sending: true, clearError: true, reviewer: selected));
    await _runSub?.cancel();
    _permissionCubit.startPolling(conversationId: state.conversationId);
    _runSub = _reviewRunResponse(runId, reviewer: selected).listen(
      (event) {
        if (event.kind.toLowerCase() == 'error' ||
            event.kind.toLowerCase() == 'failed') {
          _runCubit.markResponseReviewFailed(event.summary);
          emit(state.copyWith(sending: false, error: event.summary));
          return;
        }
        _runCubit.ingestEvent(event);
        if (isChatTranscriptEvent(event)) {
          final already = state.messages.any(
            (message) => message.id == event.id,
          );
          if (!already) {
            emit(state.copyWith(messages: [...state.messages, event]));
          }
        }
      },
      onError: (Object error) {
        _permissionCubit.stopPolling();
        _runCubit.markResponseReviewFailed(error.toString());
        emit(state.copyWith(sending: false, error: error.toString()));
      },
      onDone: () async {
        _permissionCubit.stopPolling();
        emit(state.copyWith(sending: false));
        final conversationId = state.conversationId;
        if (conversationId == null || conversationId.isEmpty) return;
        final result = await _getTimeline(conversationId);
        result.fold((_) {}, (events) {
          emit(
            state.copyWith(
              messages: events
                  .where(isChatTranscriptEvent)
                  .toList(growable: false),
              sending: false,
            ),
          );
        });
      },
      cancelOnError: false,
    );
  }

  Future<void> createTickets(String runId) async {
    if (state.sending) return;
    emit(state.copyWith(sending: true, clearError: true));
    await _runSub?.cancel();
    _permissionCubit.startPolling(conversationId: state.conversationId);
    _runSub = _createTicketsFromPlan(runId, proposer: proposerSelection).listen(
      (event) {
        if (event.kind.toLowerCase() == 'error' ||
            event.kind.toLowerCase() == 'failed') {
          emit(state.copyWith(sending: false, error: event.summary));
          return;
        }
        _runCubit.ingestEvent(event);
        if (isChatTranscriptEvent(event)) {
          final already = state.messages.any(
            (message) => message.id == event.id,
          );
          if (!already) {
            emit(state.copyWith(messages: [...state.messages, event]));
          }
        }
      },
      onError: (Object error) {
        _permissionCubit.stopPolling();
        emit(state.copyWith(sending: false, error: error.toString()));
      },
      onDone: () async {
        _permissionCubit.stopPolling();
        emit(state.copyWith(sending: false));
        final conversationId = state.conversationId;
        if (conversationId == null || conversationId.isEmpty) return;
        final result = await _getTimeline(conversationId);
        result.fold((_) {}, (events) {
          emit(
            state.copyWith(
              messages: events
                  .where(isChatTranscriptEvent)
                  .toList(growable: false),
              sending: false,
            ),
          );
        });
      },
      cancelOnError: false,
    );
  }

  Future<void> executeTickets({
    required AgentSelectionEntity executor,
    required AgentSelectionEntity reviewer,
    String? ticketId,
  }) async {
    if (state.sending) return;
    final folder = state.folder.isNotEmpty
        ? state.folder
        : _settingsCubit.state.settings.defaultFolder;
    if (folder.isEmpty) {
      emit(state.copyWith(error: 'Set a project folder first.'));
      return;
    }
    emit(
      state.copyWith(
        sending: true,
        folder: folder,
        clearError: true,
        proposer: executor,
        reviewer: reviewer,
      ),
    );
    await _runSub?.cancel();
    _permissionCubit.startPolling(conversationId: state.conversationId);
    _runCubit.reset();
    _runSub = _startRun(
      StartRunParams(
        folder: folder,
        prompt: ticketId == null
            ? 'Execute the next queued ticket from the board.'
            : 'Execute ticket $ticketId',
        conversationId: state.conversationId,
        mode: ConversationMode.execute,
        ticketId: ticketId,
        proposer: executor,
        reviewer: reviewer,
      ),
    ).listen(
      (event) {
        if (event.runId != null && _runCubit.state.runId == null) {
          _runCubit.bindRun(
            runId: event.runId!,
            conversationId: event.conversationId.isNotEmpty
                ? event.conversationId
                : state.conversationId,
          );
        }
        _runCubit.ingestEvent(event);
        if (isChatTranscriptEvent(event)) {
          final already = state.messages.any(
            (message) => message.id == event.id,
          );
          if (!already) {
            emit(state.copyWith(messages: [...state.messages, event]));
          }
        }
      },
      onError: (Object error) {
        _permissionCubit.stopPolling();
        emit(state.copyWith(sending: false, error: error.toString()));
      },
      onDone: () async {
        _permissionCubit.stopPolling();
        emit(state.copyWith(sending: false));
      },
      cancelOnError: false,
    );
  }

  @override
  Future<void> close() async {
    await _runSub?.cancel();
    _permissionCubit.stopPolling();
    return super.close();
  }
}
