import '../../core/utils/result.dart';
import '../entities/run.dart';
import '../repositories/run_repository.dart';

class ListRuns {
  const ListRuns(this._repository);

  final RunRepository _repository;

  Future<Result<List<RunEntity>>> call({String? conversationId}) =>
      _repository.listRuns(conversationId: conversationId);
}
