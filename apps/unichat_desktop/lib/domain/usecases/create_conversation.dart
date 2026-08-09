import '../../core/utils/result.dart';
import '../entities/conversation.dart';
import '../repositories/conversation_repository.dart';

class CreateConversationParams {
  const CreateConversationParams({
    required this.folder,
    this.title,
    this.baselineMode,
  });

  final String folder;
  final String? title;
  final String? baselineMode;
}

class CreateConversation {
  const CreateConversation(this._repo);

  final ConversationRepository _repo;

  Future<Result<ConversationEntity>> call(CreateConversationParams params) =>
      _repo.createConversation(
        folder: params.folder,
        title: params.title,
        baselineMode: params.baselineMode,
      );
}
