import '../../core/utils/result.dart';
import '../entities/run.dart';
import '../repositories/run_repository.dart';

class CancelRun {
  const CancelRun(this._repo);

  final RunRepository _repo;

  Future<Result<RunEntity>> call(String runId) => _repo.cancelRun(runId);
}
