import '../entities/agent_profile.dart';
import '../entities/timeline_event.dart';
import '../repositories/run_repository.dart';

class ReviewRunResponse {
  const ReviewRunResponse(this._repository);

  final RunRepository _repository;

  Stream<TimelineEventEntity> call(
    String runId, {
    AgentSelectionEntity? reviewer,
  }) => _repository.reviewRun(runId, reviewer: reviewer);
}
