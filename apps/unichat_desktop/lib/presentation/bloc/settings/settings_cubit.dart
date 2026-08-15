import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/network/connection_config.dart';
import '../../../core/network/dio_client.dart';
import '../../../core/utils/local_id.dart';
import '../../../data/datasources/secure_token_store.dart';
import '../../../domain/entities/conversation.dart';
import '../../../domain/entities/persona.dart';
import '../../../domain/entities/recipe_template.dart';
import '../../../domain/entities/settings.dart';
import '../../../domain/entities/workflow.dart';
import '../../../domain/repositories/project_repository.dart';
import '../../../domain/usecases/get_settings.dart';
import '../../../domain/usecases/pick_project_folder.dart';
import '../../../domain/usecases/save_settings.dart';
import '../../widgets/settings/settings_section_id.dart';

class SettingsState extends Equatable {
  const SettingsState({
    this.settings = const AppSettingsEntity(),
    this.baseUrl = '',
    this.token = '',
    this.recentProjects = const [],
    this.loading = false,
    this.saving = false,
    this.dirty = false,
    this.section = SettingsSectionId.general,
    this.selectedWorkflowId,
    this.selectedStepId,
    this.expandedPersonaId,
    this.error,
    this.saved = false,
  });

  final AppSettingsEntity settings;
  final String baseUrl;
  final String token;
  final List<String> recentProjects;
  final bool loading;
  final bool saving;
  final bool dirty;
  final SettingsSectionId section;
  final String? selectedWorkflowId;
  final String? selectedStepId;
  final String? expandedPersonaId;
  final String? error;
  final bool saved;

  List<PersonaEntity> get personas => settings.personas;
  List<WorkflowEntity> get workflows => settings.workflows;

  WorkflowEntity? get selectedWorkflow {
    final id = selectedWorkflowId;
    if (id == null) return null;
    for (final w in settings.workflows) {
      if (w.id == id) return w;
    }
    return null;
  }

  WorkflowStepEntity? get selectedStep {
    final wf = selectedWorkflow;
    final sid = selectedStepId;
    if (wf == null || sid == null) return null;
    for (final s in wf.steps) {
      if (s.id == sid) return s;
    }
    return null;
  }

  /// First safety error among workflows, if any.
  String? get firstWorkflowSafetyError {
    for (final w in settings.workflows) {
      final e = workflowSafetyError(w);
      if (e != null) return e;
    }
    return null;
  }

  SettingsState copyWith({
    AppSettingsEntity? settings,
    String? baseUrl,
    String? token,
    List<String>? recentProjects,
    bool? loading,
    bool? saving,
    bool? dirty,
    SettingsSectionId? section,
    String? selectedWorkflowId,
    String? selectedStepId,
    String? expandedPersonaId,
    String? error,
    bool? saved,
    bool clearError = false,
    bool clearSelectedWorkflow = false,
    bool clearSelectedStep = false,
    bool clearExpandedPersona = false,
  }) {
    return SettingsState(
      settings: settings ?? this.settings,
      baseUrl: baseUrl ?? this.baseUrl,
      token: token ?? this.token,
      recentProjects: recentProjects ?? this.recentProjects,
      loading: loading ?? this.loading,
      saving: saving ?? this.saving,
      dirty: dirty ?? this.dirty,
      section: section ?? this.section,
      selectedWorkflowId: clearSelectedWorkflow
          ? null
          : (selectedWorkflowId ?? this.selectedWorkflowId),
      selectedStepId: clearSelectedStep
          ? null
          : (selectedStepId ?? this.selectedStepId),
      expandedPersonaId: clearExpandedPersona
          ? null
          : (expandedPersonaId ?? this.expandedPersonaId),
      error: clearError ? null : (error ?? this.error),
      saved: saved ?? this.saved,
    );
  }

  @override
  List<Object?> get props => [
    settings,
    baseUrl,
    token,
    recentProjects,
    loading,
    saving,
    dirty,
    section,
    selectedWorkflowId,
    selectedStepId,
    expandedPersonaId,
    error,
    saved,
  ];
}

class SettingsCubit extends Cubit<SettingsState> {
  SettingsCubit(
    this._load,
    this._save,
    this._dio,
    this._tokenStore,
    this._projects,
    this._pickFolder,
  ) : super(
        SettingsState(
          baseUrl: _dio.config.baseUrl,
          token: _dio.config.apiToken,
        ),
      );

  final GetSettings _load;
  final SaveSettings _save;
  final DioClient _dio;
  final SecureTokenStore _tokenStore;
  final ProjectRepository _projects;
  final PickProjectFolder _pickFolder;

  void setSection(SettingsSectionId section) {
    emit(state.copyWith(section: section, saved: false));
  }

  Future<void> load({SettingsSectionId? section}) async {
    var token = _dio.config.apiToken;
    if (token.isEmpty) {
      try {
        token = (await _tokenStore.getToken())?.trim() ?? '';
      } catch (_) {
        token = '';
      }
      if (token.isNotEmpty) {
        _dio.setToken(token);
      }
    }
    emit(
      state.copyWith(
        loading: true,
        clearError: true,
        saved: false,
        baseUrl: _dio.config.baseUrl,
        token: token,
        section: section ?? state.section,
      ),
    );
    final result = await _load();
    result.fold((f) => emit(state.copyWith(loading: false, error: f.message)), (
      s,
    ) {
      final selectedWf = state.selectedWorkflowId;
      final stillExists =
          selectedWf != null && s.workflows.any((w) => w.id == selectedWf);
      emit(
        state.copyWith(
          settings: s,
          loading: false,
          dirty: false,
          clearError: true,
          selectedWorkflowId: stillExists
              ? selectedWf
              : (s.workflows.isNotEmpty ? s.workflows.first.id : null),
          clearSelectedWorkflow: !stillExists && s.workflows.isEmpty,
          clearSelectedStep: true,
        ),
      );
    });
    await loadRecents();
  }

  Future<void> loadRecents() async {
    final recents = await _projects.getRecents();
    if (isClosed) return;
    emit(state.copyWith(recentProjects: recents));
  }

  Future<void> refreshAgentModels(String agentId) async {
    try {
      emit(state.copyWith(loading: true, clearError: true, saved: false));
      await _dio.dio.get<dynamic>(
        '/api/agents/${Uri.encodeComponent(agentId)}/models',
      );
      await load(section: SettingsSectionId.agents);
    } catch (error) {
      if (isClosed) return;
      emit(
        state.copyWith(
          loading: false,
          error: 'Could not load models for $agentId: $error',
        ),
      );
    }
  }

  void setBaseUrl(String v) =>
      emit(state.copyWith(baseUrl: v, dirty: true, saved: false));

  void setToken(String v) =>
      emit(state.copyWith(token: v, dirty: true, saved: false));

  void updateSettings(AppSettingsEntity next) {
    emit(
      state.copyWith(
        settings: next,
        dirty: true,
        saved: false,
        clearError: true,
      ),
    );
  }

  void setDefaultFolder(String v) {
    updateSettings(state.settings.copyWith(defaultFolder: v));
  }

  void patchPipeline({
    ConversationMode? defaultMode,
    String? editorAgentId,
    String? reviewerAgentId,
    bool clearReviewer = false,
    int? maxRounds,
    bool? autoApply,
    String? defaultTestCommand,
    BaselineMode? defaultBaselineMode,
    bool? skipReviewDefault,
    bool? autoApprovePermissions,
    bool? notificationSounds,
    bool? clarifyFirst,
    bool? reviewPlanWithSecondAgent,
    String? defaultWorkflowId,
    bool clearDefaultWorkflowId = false,
  }) {
    updateSettings(
      state.settings.copyWith(
        defaultMode: defaultMode,
        editorAgentId: editorAgentId,
        reviewerAgentId: reviewerAgentId,
        clearReviewerAgentId: clearReviewer,
        maxRounds: maxRounds,
        autoApply: autoApply,
        defaultTestCommand: defaultTestCommand,
        defaultBaselineMode: defaultBaselineMode,
        skipReviewDefault: skipReviewDefault,
        autoApprovePermissions: autoApprovePermissions,
        notificationSounds: notificationSounds,
        clarifyFirst: clarifyFirst,
        reviewPlanWithSecondAgent: reviewPlanWithSecondAgent,
        defaultWorkflowId: defaultWorkflowId,
        clearDefaultWorkflowId: clearDefaultWorkflowId,
      ),
    );
  }

  // ── Personas ──────────────────────────────────────────────────────────

  void togglePersonaExpanded(String id) {
    if (state.expandedPersonaId == id) {
      emit(state.copyWith(clearExpandedPersona: true));
    } else {
      emit(state.copyWith(expandedPersonaId: id));
    }
  }

  void addPersona() {
    final agents = state.settings.agents.where((a) => a.enabled).toList();
    final agentId = agents.isNotEmpty
        ? agents.first.id
        : (state.settings.editorAgentId.isNotEmpty
              ? state.settings.editorAgentId
              : 'grok');
    final p = PersonaEntity(
      id: newLocalId('persona'),
      name: 'New persona',
      agentId: agentId,
      systemPrompt: '',
      access: PersonaAccess.readWrite,
    );
    updateSettings(
      state.settings.copyWith(personas: [...state.settings.personas, p]),
    );
    emit(state.copyWith(expandedPersonaId: p.id, dirty: true, saved: false));
  }

  void updatePersona(PersonaEntity persona) {
    final next = state.settings.personas
        .map((p) => p.id == persona.id ? persona : p)
        .toList();
    // Keep step agentId in sync when persona agent changes.
    final workflows = state.settings.workflows.map((w) {
      final steps = w.steps.map((s) {
        if (s.personaId == persona.id && s.agentId != persona.agentId) {
          return s.copyWith(agentId: persona.agentId);
        }
        return s;
      }).toList();
      return w.copyWith(steps: steps);
    }).toList();
    updateSettings(
      state.settings.copyWith(personas: next, workflows: workflows),
    );
  }

  void removePersona(String id) {
    final usedIn = state.settings.workflows
        .where((w) => w.steps.any((s) => s.personaId == id))
        .map((w) => w.name)
        .toList();
    if (usedIn.isNotEmpty) {
      emit(
        state.copyWith(
          error:
              'Persona is used in: ${usedIn.join(", ")}. Reassign steps first.',
        ),
      );
      return;
    }
    updateSettings(
      state.settings.copyWith(
        personas: state.settings.personas.where((p) => p.id != id).toList(),
      ),
    );
    if (state.expandedPersonaId == id) {
      emit(state.copyWith(clearExpandedPersona: true, dirty: true));
    }
  }

  // ── Workflows / recipes ───────────────────────────────────────────────

  void selectWorkflow(String? id) {
    emit(
      state.copyWith(
        selectedWorkflowId: id,
        clearSelectedWorkflow: id == null,
        clearSelectedStep: true,
      ),
    );
  }

  void selectStep(String? id) {
    emit(state.copyWith(selectedStepId: id, clearSelectedStep: id == null));
  }

  void addWorkflowFromTemplate(RecipeTemplate tpl) {
    if (state.settings.personas.isEmpty) {
      emit(
        state.copyWith(
          error: 'Add at least one persona before creating a team recipe.',
          section: SettingsSectionId.personas,
        ),
      );
      return;
    }
    final wf = instantiateRecipeTemplate(
      tpl,
      personas: state.settings.personas,
      fallbackAgentId: state.settings.editorAgentId,
    );
    updateSettings(
      state.settings.copyWith(workflows: [...state.settings.workflows, wf]),
    );
    emit(
      state.copyWith(
        selectedWorkflowId: wf.id,
        clearSelectedStep: true,
        section: SettingsSectionId.workflows,
        dirty: true,
        saved: false,
      ),
    );
  }

  void addBlankWorkflow() {
    if (state.settings.personas.isEmpty) {
      emit(
        state.copyWith(
          error: 'Add at least one persona before creating a team recipe.',
          section: SettingsSectionId.personas,
        ),
      );
      return;
    }
    final p = state.settings.personas.first;
    final step = WorkflowStepEntity(
      id: newLocalId('s'),
      personaId: p.id,
      agentId: p.agentId,
      job: WorkflowStepJob.ask,
      label: 'Answer or investigate',
    );
    final wf = WorkflowEntity(
      id: newLocalId('wf'),
      name: 'Untitled recipe',
      description: '',
      steps: [step],
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
    updateSettings(
      state.settings.copyWith(workflows: [...state.settings.workflows, wf]),
    );
    emit(
      state.copyWith(
        selectedWorkflowId: wf.id,
        selectedStepId: step.id,
        dirty: true,
        saved: false,
      ),
    );
  }

  void updateWorkflow(WorkflowEntity workflow) {
    final next = state.settings.workflows
        .map((w) => w.id == workflow.id ? workflow : w)
        .toList();
    updateSettings(state.settings.copyWith(workflows: next));
  }

  void removeWorkflow(String id) {
    final next = state.settings.workflows.where((w) => w.id != id).toList();
    final clearDefault = state.settings.defaultWorkflowId == id;
    updateSettings(
      state.settings.copyWith(
        workflows: next,
        clearDefaultWorkflowId: clearDefault,
      ),
    );
    if (state.selectedWorkflowId == id) {
      emit(
        state.copyWith(
          selectedWorkflowId: next.isNotEmpty ? next.first.id : null,
          clearSelectedWorkflow: next.isEmpty,
          clearSelectedStep: true,
          dirty: true,
        ),
      );
    }
  }

  void duplicateWorkflow(String id) {
    final src = state.settings.workflows.where((w) => w.id == id).firstOrNull;
    if (src == null) return;
    final copy = src.copyWith(
      id: newLocalId('wf'),
      name: '${src.name} (copy)',
      steps: src.steps.map((s) => s.copyWith(id: newLocalId('s'))).toList(),
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
    updateSettings(
      state.settings.copyWith(workflows: [...state.settings.workflows, copy]),
    );
    emit(
      state.copyWith(
        selectedWorkflowId: copy.id,
        clearSelectedStep: true,
        dirty: true,
      ),
    );
  }

  void addStep({int? afterIndex}) {
    final wf = state.selectedWorkflow;
    if (wf == null) return;
    final p = state.settings.personas.isNotEmpty
        ? state.settings.personas.first
        : null;
    final step = WorkflowStepEntity(
      id: newLocalId('s'),
      personaId: p?.id ?? '',
      agentId: p?.agentId ?? state.settings.editorAgentId,
      job: WorkflowStepJob.ask,
      label: 'Answer or investigate',
    );
    final steps = [...wf.steps];
    final idx = afterIndex ?? steps.length;
    steps.insert(idx.clamp(0, steps.length), step);
    updateWorkflow(wf.copyWith(steps: steps, updatedAt: DateTime.now()));
    emit(state.copyWith(selectedStepId: step.id, dirty: true));
  }

  void updateStep(WorkflowStepEntity step) {
    final wf = state.selectedWorkflow;
    if (wf == null) return;
    // Sync agentId from persona when persona changes.
    var next = step;
    final persona = state.settings.personas
        .where((p) => p.id == step.personaId)
        .firstOrNull;
    if (persona != null && next.agentId != persona.agentId) {
      next = next.copyWith(agentId: persona.agentId);
    }
    final steps = wf.steps.map((s) => s.id == next.id ? next : s).toList();
    updateWorkflow(wf.copyWith(steps: steps, updatedAt: DateTime.now()));
  }

  void removeStep(String stepId) {
    final wf = state.selectedWorkflow;
    if (wf == null) return;
    if (wf.steps.length <= 1) {
      emit(state.copyWith(error: 'A recipe needs at least one step.'));
      return;
    }
    final steps = wf.steps.where((s) => s.id != stepId).toList();
    updateWorkflow(wf.copyWith(steps: steps, updatedAt: DateTime.now()));
    if (state.selectedStepId == stepId) {
      emit(
        state.copyWith(
          selectedStepId: steps.isNotEmpty ? steps.first.id : null,
          clearSelectedStep: steps.isEmpty,
          dirty: true,
        ),
      );
    }
  }

  /// Reorder steps. [newIndex] is the final destination index (as in
  /// [ReorderableListView.onReorderItem] — already adjusted).
  void reorderSteps(int oldIndex, int newIndex) {
    final wf = state.selectedWorkflow;
    if (wf == null) return;
    if (oldIndex == newIndex) return;
    final steps = [...wf.steps];
    if (oldIndex < 0 ||
        oldIndex >= steps.length ||
        newIndex < 0 ||
        newIndex >= steps.length) {
      return;
    }
    final item = steps.removeAt(oldIndex);
    steps.insert(newIndex, item);
    updateWorkflow(wf.copyWith(steps: steps, updatedAt: DateTime.now()));
  }

  void addReviewAfterLastWrite() {
    final wf = state.selectedWorkflow;
    if (wf == null) return;
    var lastWrite = -1;
    for (var i = 0; i < wf.steps.length; i++) {
      if (isWriteCapableStepJob(wf.steps[i].job)) lastWrite = i;
    }
    if (lastWrite < 0) return;
    final ro =
        state.settings.personas
            .where((p) => p.access == PersonaAccess.readOnly)
            .firstOrNull ??
        state.settings.personas.firstOrNull;
    final step = WorkflowStepEntity(
      id: newLocalId('s'),
      personaId: ro?.id ?? '',
      agentId: ro?.agentId ?? state.settings.reviewerAgentId ?? 'codex',
      job: WorkflowStepJob.review,
      label: 'Review code',
      instructions: 'Review the concrete isolation tree and patch bundle.',
    );
    final steps = [...wf.steps]..insert(lastWrite + 1, step);
    updateWorkflow(wf.copyWith(steps: steps, updatedAt: DateTime.now()));
    emit(state.copyWith(selectedStepId: step.id, dirty: true));
  }

  // ── Project folder helpers ────────────────────────────────────────────

  Future<void> applyProjectFolder(String path) async {
    final trimmed = path.trim();
    if (trimmed.isEmpty) return;
    setDefaultFolder(trimmed);
    await _projects.addRecent(trimmed);
    await loadRecents();
    await save();
  }

  Future<String?> browseProjectFolder() async {
    final result = await _pickFolder();
    final failure = result.failureOrNull;
    if (failure != null) {
      emit(state.copyWith(error: failure.message));
      return null;
    }
    final path = result.valueOrNull;
    if (path == null || path.trim().isEmpty) return null;
    await applyProjectFolder(path);
    return path;
  }

  Future<String?> pickFolderOnly() async {
    final result = await _pickFolder();
    final failure = result.failureOrNull;
    if (failure != null) {
      emit(state.copyWith(error: failure.message));
      return null;
    }
    return result.valueOrNull;
  }

  Future<void> rememberFolder(String path) async {
    final trimmed = path.trim();
    if (trimmed.isEmpty) return;
    await _projects.addRecent(trimmed);
    await loadRecents();
  }

  Future<void> clearRecents() async {
    await _projects.clearRecents();
    await loadRecents();
  }

  Future<void> discardChanges() async {
    await load(section: state.section);
  }

  Future<void> save() async {
    final safety = state.firstWorkflowSafetyError;
    if (safety != null) {
      emit(
        state.copyWith(
          error: safety,
          section: SettingsSectionId.workflows,
          saving: false,
        ),
      );
      return;
    }

    emit(state.copyWith(saving: true, clearError: true, saved: false));
    final token = state.token.trim();
    _dio.updateConfig(
      ConnectionConfig(baseUrl: state.baseUrl, apiToken: token),
    );
    try {
      await _tokenStore.setToken(token);
    } catch (_) {}

    final result = await _save(state.settings);
    result.fold(
      (f) => emit(state.copyWith(saving: false, error: f.message)),
      (s) => emit(
        state.copyWith(
          settings: s,
          token: token,
          saving: false,
          saved: true,
          dirty: false,
          clearError: true,
        ),
      ),
    );
    final folder = state.settings.defaultFolder.trim();
    if (folder.isNotEmpty) {
      await _projects.addRecent(folder);
      await loadRecents();
    }
  }
}
