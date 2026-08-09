import '../../core/utils/result.dart';
import '../entities/timeline_event.dart';
import '../repositories/conversation_repository.dart';

class GetTimeline {
  const GetTimeline(this._repo);

  final ConversationRepository _repo;

  Future<Result<List<TimelineEventEntity>>> call(String conversationId) =>
      _repo.getTimeline(conversationId);
}
