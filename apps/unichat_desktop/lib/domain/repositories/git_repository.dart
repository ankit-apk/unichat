import 'package:equatable/equatable.dart';

import '../../core/utils/result.dart';

/// Lightweight git status for the project bar (optional feature).
class GitStatusEntity extends Equatable {
  const GitStatusEntity({
    required this.folder,
    this.branch,
    this.dirty = false,
    this.ahead = 0,
    this.behind = 0,
    this.head,
    this.raw = const {},
  });

  final String folder;
  final String? branch;
  final bool dirty;
  final int ahead;
  final int behind;
  final String? head;
  final Map<String, dynamic> raw;

  @override
  List<Object?> get props =>
      [folder, branch, dirty, ahead, behind, head, raw];
}

/// Port for GET/POST /api/git/* (optional UI).
abstract class GitRepository {
  Future<Result<GitStatusEntity>> status(String folder);

  /// Local branch names (remotes filtered when the API returns objects).
  Future<Result<List<String>>> branches(String folder);

  Future<Result<GitStatusEntity>> checkout(String folder, String branch);

  Future<Result<GitStatusEntity>> createBranch(
    String folder,
    String name, {
    bool checkout = true,
  });
}
