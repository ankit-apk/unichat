import '../../core/utils/result.dart';
import '../entities/run.dart';
import '../repositories/run_repository.dart';

class ApplyRun {
  const ApplyRun(this._repo);

  final RunRepository _repo;

  Future<Result<RunEntity>> call(String runId) => _repo.applyRun(runId);
}
