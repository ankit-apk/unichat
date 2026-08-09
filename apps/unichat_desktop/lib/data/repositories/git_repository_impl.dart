import '../../core/error/failures.dart';
import '../../core/utils/result.dart';
import '../../domain/repositories/git_repository.dart';
import '../datasources/error_mapper.dart';
import '../datasources/unichat_remote_datasource.dart';
import '../models/json_helpers.dart';

class GitRepositoryImpl implements GitRepository {
  GitRepositoryImpl(this._remote);

  final UnichatRemoteDatasource _remote;

  GitStatusEntity _parseStatus(String folder, Map<String, dynamic> json) {
    // Prefer nested status from mutation responses.
    final nested = asMapOrNull(json['status']);
    final src = nested ?? json;
    return GitStatusEntity(
      folder: folder,
      branch: src['branch']?.toString(),
      dirty: asBool(src['dirty']),
      ahead: asInt(src['ahead']),
      behind: asInt(src['behind']),
      head: src['head']?.toString() ?? src['gitHead']?.toString(),
      raw: Map<String, dynamic>.from(src),
    );
  }

  @override
  Future<Result<GitStatusEntity>> status(String folder) async {
    try {
      final json = await _remote.gitStatus(folder);
      return Success(_parseStatus(folder, json));
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<List<String>>> branches(String folder) async {
    try {
      final json = await _remote.gitBranches(folder);
      final list = json['branches'] ?? json['items'] ?? json;
      if (list is! List) return const Success([]);
      final names = <String>[];
      for (final e in list) {
        if (e is Map) {
          final m = Map<String, dynamic>.from(e);
          if (asBool(m['remote'])) continue;
          final name = m['name']?.toString();
          if (name != null && name.isNotEmpty) names.add(name);
        } else {
          final s = e.toString();
          if (s.isNotEmpty) names.add(s);
        }
      }
      return Success(names);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<GitStatusEntity>> checkout(String folder, String branch) async {
    try {
      final json = await _remote.gitCheckout(folder, branch);
      if (json['ok'] == false) {
        return Err(
          ServerFailure(
            json['message']?.toString() ??
                json['error']?.toString() ??
                'Checkout failed',
          ),
        );
      }
      return Success(_parseStatus(folder, json));
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<GitStatusEntity>> createBranch(
    String folder,
    String name, {
    bool checkout = true,
  }) async {
    try {
      final json = await _remote.gitCreateBranch(
        folder,
        name,
        checkout: checkout,
      );
      if (json['ok'] == false) {
        return Err(
          ServerFailure(
            json['message']?.toString() ??
                json['error']?.toString() ??
                'Create branch failed',
          ),
        );
      }
      return Success(_parseStatus(folder, json));
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }
}
