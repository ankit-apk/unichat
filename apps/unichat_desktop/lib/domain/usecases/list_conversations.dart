import '../../core/utils/result.dart';
import '../entities/conversation.dart';
import '../repositories/conversation_repository.dart';

class ListConversations {
  const ListConversations(this._repo);

  final ConversationRepository _repo;

  Future<Result<List<ConversationEntity>>> call() =>
      _repo.listConversations();
}
