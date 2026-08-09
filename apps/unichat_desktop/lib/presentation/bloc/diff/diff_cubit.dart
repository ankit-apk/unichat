import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../domain/entities/diff.dart';
import '../../../domain/usecases/apply_run.dart';
import '../../../domain/usecases/get_run_diff.dart';

class DiffUiState extends Equatable {
  const DiffUiState({
    this.loading = false,
    this.error,
    this.payload,
    this.selectedPath,
    this.selectedPaths = const {},
    this.sideBySide = true,
    this.projectFolder,
    this.applying = false,
    this.applySuccess = false,
  });

  final bool loading;
  final String? error;
  final DiffPayloadEntity? payload;
  final String? selectedPath;

  /// Paths checked for selective apply. Default: all when diff loads.
  final Set<String> selectedPaths;
  final bool sideBySide;
  final String? projectFolder;
  final bool applying;
  final bool applySuccess;

  FileDiffEntity? get selectedFile {
    final p = payload;
    final path = selectedPath;
    if (p == null || path == null) return null;
    for (final f in p.files) {
      if (f.path == path) return f;
    }
    return null;
  }

  int get selectedCount => selectedPaths.length;

  DiffUiState copyWith({
    bool? loading,
    String? error,
    DiffPayloadEntity? payload,
    String? selectedPath,
    Set<String>? selectedPaths,
    bool? sideBySide,
    String? projectFolder,
    bool? applying,
    bool? applySuccess,
    bool clearError = false,
    bool clearSelectedPath = false,
  }) {
    return DiffUiState(
      loading: loading ?? this.loading,
      error: clearError ? null : (error ?? this.error),
      payload: payload ?? this.payload,
      selectedPath:
          clearSelectedPath ? null : (selectedPath ?? this.selectedPath),
      selectedPaths: selectedPaths ?? this.selectedPaths,
      sideBySide: sideBySide ?? this.sideBySide,
      projectFolder: projectFolder ?? this.projectFolder,
      applying: applying ?? this.applying,
      applySuccess: applySuccess ?? this.applySuccess,
    );
  }

  @override
  List<Object?> get props => [
        loading,
        error,
        payload,
        selectedPath,
        selectedPaths,
        sideBySide,
        projectFolder,
        applying,
        applySuccess,
      ];
}

class DiffCubit extends Cubit<DiffUiState> {
  DiffCubit(this._getDiff, this._applyRun) : super(const DiffUiState());

  final GetRunDiff _getDiff;
  final ApplyRun _applyRun;
  String? _runId;

  String? get runId => _runId ?? state.payload?.runId;

  void setProjectFolder(String? folder) {
    final trimmed = folder?.trim();
    emit(
      state.copyWith(
        projectFolder: (trimmed == null || trimmed.isEmpty) ? null : trimmed,
      ),
    );
  }

  Future<void> load(String runId) async {
    _runId = runId;
    emit(
      state.copyWith(
        loading: true,
        applySuccess: false,
        clearError: true,
      ),
    );
    final result = await _getDiff(runId);
    result.fold(
      (f) => emit(
        state.copyWith(
          loading: false,
          error: f.message,
        ),
      ),
      (payload) {
        final allPaths = payload.files.map((f) => f.path).toSet();
        emit(
          state.copyWith(
            loading: false,
            payload: payload,
            selectedPaths: allPaths,
            selectedPath:
                payload.files.isNotEmpty ? payload.files.first.path : null,
            clearError: true,
          ),
        );
      },
    );
  }

  void selectFile(String path) {
    emit(state.copyWith(selectedPath: path));
  }

  void togglePath(String path) {
    final next = Set<String>.from(state.selectedPaths);
    if (next.contains(path)) {
      next.remove(path);
    } else {
      next.add(path);
    }
    emit(state.copyWith(selectedPaths: next));
  }

  void selectAll() {
    final paths = state.payload?.files.map((f) => f.path).toSet() ?? {};
    emit(state.copyWith(selectedPaths: paths));
  }

  void selectNone() {
    emit(state.copyWith(selectedPaths: const {}));
  }

  void setSideBySide(bool value) {
    emit(state.copyWith(sideBySide: value));
  }

  /// Selective apply. Empty [selectedPaths] never calls the repo (ApplyRun
  /// also rejects empty lists).
  Future<bool> applySelected({bool force = false}) async {
    final id = runId;
    if (id == null) {
      emit(state.copyWith(error: 'No run loaded'));
      return false;
    }
    final paths = state.selectedPaths.toList();
    if (paths.isEmpty) {
      emit(state.copyWith(error: 'Select at least one file to apply'));
      return false;
    }
    emit(state.copyWith(applying: true, clearError: true));
    final result = await _applyRun(id, paths: paths, force: force);
    return result.fold(
      (f) {
        emit(state.copyWith(applying: false, error: f.message));
        return false;
      },
      (_) {
        emit(
          state.copyWith(
            applying: false,
            applySuccess: true,
            clearError: true,
          ),
        );
        return true;
      },
    );
  }

  Future<bool> forceApply() => applySelected(force: true);

  void clearError() {
    if (state.error != null) {
      emit(state.copyWith(clearError: true));
    }
  }
}
