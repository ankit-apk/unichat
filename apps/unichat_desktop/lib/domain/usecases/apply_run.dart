import '../../core/error/failures.dart';
import '../../core/utils/result.dart';
import '../entities/run.dart';
import '../repositories/run_repository.dart';

class ApplyRun {
  const ApplyRun(this._repo);

  final RunRepository _repo;

  /// [paths] null = full bundle apply; non-null must be non-empty (selective).
  Future<Result<RunEntity>> call(
    String runId, {
    List<String>? paths,
    bool force = false,
  }) {
    if (paths != null && paths.isEmpty) {
      return Future.value(
        const Err(ServerFailure('Select at least one file to apply')),
      );
    }
    return _repo.applyRun(runId, paths: paths, force: force);
  }
}
