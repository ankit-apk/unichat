import '../../core/error/failures.dart';
import '../../core/utils/result.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/entities/plan.dart';
import '../../domain/entities/timeline_event.dart';
import '../../domain/repositories/conversation_repository.dart';
import '../datasources/error_mapper.dart';
import '../datasources/unichat_remote_datasource.dart';
import '../models/conversation_model.dart';
import '../models/json_helpers.dart';
import '../models/plan_model.dart';
import '../models/timeline_event_model.dart';

class ConversationRepositoryImpl implements ConversationRepository {
  ConversationRepositoryImpl(this._remote);

  final UnichatRemoteDatasource _remote;

  @override
  Future<Result<List<ConversationEntity>>> listConversations() async {
    try {
      final rows = await _remote.listConversations();
      return Success(
        rows.map((j) => ConversationModel.fromJson(j).toEntity()).toList(),
      );
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<ConversationEntity>> getConversation(String id) async {
    try {
      final json = await _remote.getConversation(id);
      final convRaw = asMapOrNull(json['conversation']);
      if (convRaw != null) {
        return Success(ConversationModel.fromJson(convRaw).toEntity());
      }
      if (json.containsKey('id')) {
        return Success(ConversationModel.fromJson(json).toEntity());
      }
      return const Err(
        ParseFailure('Missing conversation in detail response'),
      );
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<ConversationEntity>> createConversation({
    required String folder,
    String? title,
    String? baselineMode,
  }) async {
    try {
      final json = await _remote.createConversation({
        'folder': folder,
        'title': ?title,
        'baselineMode': ?baselineMode,
      });
      return Success(ConversationModel.fromJson(json).toEntity());
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<ConversationEntity>> updateConversation({
    required String id,
    ConversationMode? mode,
    bool clearPlan = false,
  }) async {
    try {
      final body = <String, dynamic>{
        if (mode != null) 'mode': mode.apiValue,
        if (clearPlan) 'plan': null,
      };
      final json = await _remote.patchConversation(id, body);
      final convRaw = asMapOrNull(json['conversation']);
      if (convRaw != null) {
        return Success(ConversationModel.fromJson(convRaw).toEntity());
      }
      if (json.containsKey('id')) {
        return Success(ConversationModel.fromJson(json).toEntity());
      }
      return const Err(
        ParseFailure('Missing conversation in patch response'),
      );
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<List<TimelineEventEntity>>> getTimeline(
    String conversationId,
  ) async {
    try {
      final rows = await _remote.getTimeline(conversationId);
      return Success(
        rows.map((j) => TimelineEventModel.fromJson(j).toEntity()).toList(),
      );
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<ConversationPlanEntity>> approvePlan({
    required String conversationId,
    String action = 'approve',
  }) async {
    try {
      final json = await _remote.approvePlan(
        conversationId,
        action: action,
      );
      final planRaw = asMapOrNull(json['plan']) ??
          asMapOrNull(asMapOrNull(json['conversation'])?['plan']);
      if (planRaw == null) {
        return const Err(ParseFailure('Missing plan in approve response'));
      }
      return Success(PlanModel.fromJson(planRaw).toEntity());
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }
}
