import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/network/connection_config.dart';
import '../../../core/network/dio_client.dart';
import '../../../domain/entities/persona.dart';
import '../../../domain/entities/settings.dart';
import '../../../domain/entities/workflow.dart';
import '../../../domain/usecases/get_settings.dart';
import '../../../domain/usecases/save_settings.dart';

class SettingsState extends Equatable {
  const SettingsState({
    this.settings = const AppSettingsEntity(),
    this.baseUrl = '',
    this.token = '',
    this.loading = false,
    this.saving = false,
    this.error,
    this.saved = false,
  });

  final AppSettingsEntity settings;
  final String baseUrl;
  final String token;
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
      loading: loading ?? this.loading,
      saving: saving ?? this.saving,
      error: clearError ? null : (error ?? this.error),
      saved: saved ?? this.saved,
    );
  }

  @override
  List<Object?> get props =>
      [settings, baseUrl, token, loading, saving, error, saved];
}

class SettingsCubit extends Cubit<SettingsState> {
  SettingsCubit(this._load, this._save, this._dio)
      : super(
          SettingsState(
            baseUrl: _dio.config.baseUrl,
            token: _dio.config.apiToken,
          ),
        );

  final GetSettings _load;
  final SaveSettings _save;
  final DioClient _dio;

  Future<void> load() async {
    emit(
      state.copyWith(
        loading: true,
        clearError: true,
        saved: false,
        baseUrl: _dio.config.baseUrl,
        token: _dio.config.apiToken,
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
  }

  void setBaseUrl(String v) =>
      emit(state.copyWith(baseUrl: v, saved: false));

  void setToken(String v) => emit(state.copyWith(token: v, saved: false));

  void setDefaultFolder(String v) {
    emit(
      state.copyWith(
        settings: state.settings.copyWith(defaultFolder: v),
        saved: false,
      ),
    );
  }

  Future<void> save() async {
    emit(state.copyWith(saving: true, clearError: true, saved: false));
    _dio.updateConfig(
      ConnectionConfig(baseUrl: state.baseUrl, apiToken: state.token),
    );
    final result = await _save(state.settings);
    result.fold(
      (f) => emit(state.copyWith(saving: false, error: f.message)),
      (s) => emit(
        state.copyWith(
          settings: s,
          saving: false,
          saved: true,
          clearError: true,
        ),
      ),
    );
  }
}
