import '../../core/utils/result.dart';
import '../entities/diff.dart';
import '../repositories/run_repository.dart';

class GetRunDiff {
  GetRunDiff(this._repo);

  final RunRepository _repo;

  Future<Result<DiffPayloadEntity>> call(String runId) => _repo.getDiff(runId);
}
