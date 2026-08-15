import '../entities/agent_profile.dart';
import '../entities/timeline_event.dart';
import '../repositories/run_repository.dart';

class CreateTicketsFromPlan {
  const CreateTicketsFromPlan(this._repository);

  final RunRepository _repository;

  Stream<TimelineEventEntity> call(
    String runId, {
    AgentSelectionEntity? proposer,
  }) => _repository.createTickets(runId, proposer: proposer);
}
