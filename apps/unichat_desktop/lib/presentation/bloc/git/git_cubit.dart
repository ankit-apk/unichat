import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../domain/repositories/git_repository.dart';

class GitUiState extends Equatable {
  const GitUiState({
    this.folder = '',
    this.branch,
    this.dirty = false,
    this.ahead = 0,
    this.behind = 0,
    this.branches = const [],
    this.isRepo = false,
    this.loading = false,
    this.busy = false,
    this.error,
  });

  final String folder;
  final String? branch;
  final bool dirty;
  final int ahead;
  final int behind;
  final List<String> branches;
  final bool isRepo;
  final bool loading;
  final bool busy;
  final String? error;

  bool get visible => folder.isNotEmpty && isRepo;

  GitUiState copyWith({
    String? folder,
    String? branch,
    bool? dirty,
    int? ahead,
    int? behind,
    List<String>? branches,
    bool? isRepo,
    bool? loading,
    bool? busy,
    String? error,
    bool clearBranch = false,
    bool clearError = false,
  }) {
    return GitUiState(
      folder: folder ?? this.folder,
      branch: clearBranch ? null : (branch ?? this.branch),
      dirty: dirty ?? this.dirty,
      ahead: ahead ?? this.ahead,
      behind: behind ?? this.behind,
      branches: branches ?? this.branches,
      isRepo: isRepo ?? this.isRepo,
      loading: loading ?? this.loading,
      busy: busy ?? this.busy,
      error: clearError ? null : (error ?? this.error),
    );
  }

  @override
  List<Object?> get props => [
        folder,
        branch,
        dirty,
        ahead,
        behind,
        branches,
        isRepo,
        loading,
        busy,
        error,
      ];
}

class GitCubit extends Cubit<GitUiState> {
  GitCubit(this._repo) : super(const GitUiState());

  final GitRepository _repo;

  /// Load status + branches for [folder]. Empty folder clears the bar.
  Future<void> load(String? folder) async {
    final path = folder?.trim() ?? '';
    if (path.isEmpty) {
      emit(const GitUiState());
      return;
    }
    emit(
      state.copyWith(
        folder: path,
        loading: true,
        clearError: true,
      ),
    );
    await refresh();
  }

  Future<void> refresh() async {
    final folder = state.folder;
    if (folder.isEmpty) return;

    emit(state.copyWith(loading: true, clearError: true));

    final statusResult = await _repo.status(folder);
    await statusResult.fold(
      (f) async {
        // Not a repo / offline — hide bar rather than spam errors.
        final notRepo = f.message.toLowerCase().contains('not a git') ||
            f.message.toLowerCase().contains('not a repository');
        emit(
          state.copyWith(
            loading: false,
            isRepo: false,
            clearBranch: true,
            branches: const [],
            dirty: false,
            error: notRepo ? null : f.message,
          ),
        );
      },
      (status) async {
        final isRepo = status.raw['isRepo'] != false &&
            (status.branch != null || status.raw['isRepo'] == true);
        // API returns isRepo: false for non-repos.
        final repoFlag = status.raw['isRepo'];
        final ok = repoFlag is bool ? repoFlag : isRepo;

        if (!ok) {
          emit(
            state.copyWith(
              loading: false,
              isRepo: false,
              clearBranch: true,
              branches: const [],
              dirty: false,
              clearError: true,
            ),
          );
          return;
        }

        final branchesResult = await _repo.branches(folder);
        final branches = branchesResult.valueOrNull ?? const <String>[];
        emit(
          state.copyWith(
            loading: false,
            isRepo: true,
            branch: status.branch,
            dirty: status.dirty,
            ahead: status.ahead,
            behind: status.behind,
            branches: branches,
            clearError: true,
          ),
        );
      },
    );
  }

  Future<void> checkout(String branch) async {
    final folder = state.folder;
    final name = branch.trim();
    if (folder.isEmpty || name.isEmpty || state.busy) return;
    if (name == state.branch) return;

    emit(state.copyWith(busy: true, clearError: true));
    final result = await _repo.checkout(folder, name);
    if (result.isSuccess) {
      emit(state.copyWith(busy: false, clearError: true));
      await refresh();
    } else {
      emit(
        state.copyWith(
          busy: false,
          error: result.failureOrNull?.message ?? 'Checkout failed',
        ),
      );
    }
  }

  Future<void> createBranch(String name) async {
    final folder = state.folder;
    final branchName = name.trim();
    if (folder.isEmpty || branchName.isEmpty || state.busy) return;

    emit(state.copyWith(busy: true, clearError: true));
    final result = await _repo.createBranch(folder, branchName);
    if (result.isSuccess) {
      emit(state.copyWith(busy: false, clearError: true));
      await refresh();
    } else {
      emit(
        state.copyWith(
          busy: false,
          error: result.failureOrNull?.message ?? 'Create branch failed',
        ),
      );
    }
  }

  void clear() => emit(const GitUiState());
}
