import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/network/connection_config.dart';
import '../../../core/network/dio_client.dart';
import '../../../data/datasources/secure_token_store.dart';
import '../../../domain/entities/persona.dart';
import '../../../domain/entities/settings.dart';
import '../../../domain/entities/workflow.dart';
import '../../../domain/repositories/project_repository.dart';
import '../../../domain/usecases/get_settings.dart';
import '../../../domain/usecases/pick_project_folder.dart';
import '../../../domain/usecases/save_settings.dart';

class SettingsState extends Equatable {
  const SettingsState({
    this.settings = const AppSettingsEntity(),
    this.baseUrl = '',
    this.token = '',
    this.recentProjects = const [],
    this.loading = false,
    this.saving = false,
    this.error,
    this.saved = false,
  });

  final AppSettingsEntity settings;
  final String baseUrl;
  final String token;
  final List<String> recentProjects;
  final bool loading;
  final bool saving;
  final String? error;
  final bool saved;

  List<PersonaEntity> get personas => settings.personas;
  List<WorkflowEntity> get workflows => settings.workflows;

  SettingsState copyWith({
    AppSettingsEntity? settings,
    String? baseUrl,
    String? token,
    List<String>? recentProjects,
    bool? loading,
    bool? saving,
    String? error,
    bool? saved,
    bool clearError = false,
  }) {
    return SettingsState(
      settings: settings ?? this.settings,
      baseUrl: baseUrl ?? this.baseUrl,
      token: token ?? this.token,
      recentProjects: recentProjects ?? this.recentProjects,
      loading: loading ?? this.loading,
      saving: saving ?? this.saving,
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

  Future<void> load() async {
    // Prefer live Dio token; fall back to secure store if empty.
    var token = _dio.config.apiToken;
    if (token.isEmpty) {
      token = (await _tokenStore.getToken())?.trim() ?? '';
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
      ),
    );
    final result = await _load();
    result.fold(
      (f) => emit(state.copyWith(loading: false, error: f.message)),
      (s) => emit(
        state.copyWith(
          settings: s,
          loading: false,
          clearError: true,
        ),
      ),
    );
    await loadRecents();
  }

  Future<void> loadRecents() async {
    final recents = await _projects.getRecents();
    if (isClosed) return;
    emit(state.copyWith(recentProjects: recents));
  }

  void setBaseUrl(String v) =>
      emit(state.copyWith(baseUrl: v, saved: false));

  void setToken(String v) => emit(state.copyWith(token: v, saved: false));

  /// Updates in-memory default folder (text field / partial edits).
  void setDefaultFolder(String v) {
    emit(
      state.copyWith(
        settings: state.settings.copyWith(defaultFolder: v),
        saved: false,
      ),
    );
  }

  /// Set folder, record MRU recent, and persist settings to the server.
  Future<void> applyProjectFolder(String path) async {
    final trimmed = path.trim();
    if (trimmed.isEmpty) return;
    setDefaultFolder(trimmed);
    await _projects.addRecent(trimmed);
    await loadRecents();
    await save();
  }

  /// Native folder dialog; on success applies folder + recent + save.
  /// Returns the path, or `null` if cancelled / failed.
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

  /// Pick a folder without writing settings (e.g. New chat dialog).
  /// Returns absolute path or `null` if cancelled / failed.
  Future<String?> pickFolderOnly() async {
    final result = await _pickFolder();
    final failure = result.failureOrNull;
    if (failure != null) {
      emit(state.copyWith(error: failure.message));
      return null;
    }
    return result.valueOrNull;
  }

  /// Record a path in recents without changing default folder / server settings.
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

  Future<void> save() async {
    emit(state.copyWith(saving: true, clearError: true, saved: false));
    final token = state.token.trim();
    _dio.updateConfig(
      ConnectionConfig(baseUrl: state.baseUrl, apiToken: token),
    );
    await _tokenStore.setToken(token);
    final result = await _save(state.settings);
    result.fold(
      (f) => emit(state.copyWith(saving: false, error: f.message)),
      (s) => emit(
        state.copyWith(
          settings: s,
          token: token,
          saving: false,
          saved: true,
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
