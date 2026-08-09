import '../../core/utils/result.dart';
import '../../domain/repositories/git_repository.dart';
import '../datasources/error_mapper.dart';
import '../datasources/unichat_remote_datasource.dart';
import '../models/json_helpers.dart';

class GitRepositoryImpl implements GitRepository {
  GitRepositoryImpl(this._remote);

  final UnichatRemoteDatasource _remote;

  @override
  Future<Result<GitStatusEntity>> status(String folder) async {
    try {
      final json = await _remote.gitStatus(folder);
      return Success(
        GitStatusEntity(
          folder: folder,
          branch: json['branch']?.toString(),
          dirty: asBool(json['dirty']),
          ahead: asInt(json['ahead']),
          behind: asInt(json['behind']),
          head: json['head']?.toString() ?? json['gitHead']?.toString(),
          raw: Map<String, dynamic>.from(json),
        ),
      );
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<List<String>>> branches(String folder) async {
    try {
      final json = await _remote.gitBranches(folder);
      final list = json['branches'] ?? json['items'] ?? json;
      if (list is List) {
        return Success(list.map((e) => e.toString()).toList());
      }
      return const Success([]);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }
}
