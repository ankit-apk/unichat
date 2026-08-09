import '../../core/utils/result.dart';
import '../entities/conversation.dart';
import '../entities/plan.dart';
import '../entities/timeline_event.dart';

/// Port for conversation list / create / timeline / plan gate.
abstract class ConversationRepository {
  Future<Result<List<ConversationEntity>>> listConversations();

  Future<Result<ConversationEntity>> getConversation(String id);

  Future<Result<ConversationEntity>> createConversation({
    required String folder,
    String? title,
    String? baselineMode,
  });

  Future<Result<ConversationEntity>> updateConversation({
    required String id,
    ConversationMode? mode,
    bool clearPlan = false,
  });

  Future<Result<List<TimelineEventEntity>>> getTimeline(String conversationId);

  /// Human plan gate: `approve` | `request_changes` | `draft`.
  Future<Result<ConversationPlanEntity>> approvePlan({
    required String conversationId,
    String action = 'approve',
  });
}
