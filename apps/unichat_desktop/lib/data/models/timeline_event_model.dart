import '../../domain/entities/timeline_event.dart';

/// JSON DTO for timeline events (history + NDJSON stream).
class TimelineEventModel {
  TimelineEventModel({
    required this.id,
    required this.conversationId,
    required this.kind,
    required this.actor,
    required this.summary,
    required this.createdAt,
    this.runId,
    this.payload,
    this.chatVisible = true,
  });

  final String id;
  final String conversationId;
  final String kind;
  final String actor;
  final String summary;
  final String createdAt;
  final String? runId;
  final Map<String, dynamic>? payload;
  final bool chatVisible;

  factory TimelineEventModel.fromJson(Map<String, dynamic> json) {
    Map<String, dynamic>? payload;
    final p = json['payload'];
    if (p is Map) {
      payload = Map<String, dynamic>.from(p);
    } else if (p != null) {
      payload = {'value': p};
    }

    // Stream wrappers: { type, event, runId, ... }
    final kind = json['kind']?.toString() ??
        json['type']?.toString() ??
        json['event']?.toString() ??
        'event';

    return TimelineEventModel(
      id: json['id']?.toString() ??
          'evt-${DateTime.now().microsecondsSinceEpoch}',
      conversationId: json['conversationId']?.toString() ?? '',
      kind: kind,
      actor: json['actor']?.toString() ?? 'system',
      summary: json['summary']?.toString() ??
          json['message']?.toString() ??
          json['stage']?.toString() ??
          kind,
      createdAt: json['createdAt']?.toString() ??
          DateTime.now().toIso8601String(),
      runId: json['runId']?.toString() ?? json['id']?.toString(),
      payload: payload ??
          Map<String, dynamic>.from(json)
            ..removeWhere(
              (k, _) => const {
                'id',
                'conversationId',
                'kind',
                'type',
                'event',
                'actor',
                'summary',
                'message',
                'createdAt',
                'runId',
              }.contains(k),
            ),
      chatVisible: _resolveChatVisible(json, kind),
    );
  }

  /// final_reply / draft_reply are always transcript-worthy even if a payload
  /// omits chatVisible or sets it oddly.
  static bool _resolveChatVisible(Map<String, dynamic> json, String kind) {
    final k = kind.toLowerCase();
    if (k == 'final_reply' ||
        k == 'draft_reply' ||
        k == 'user_prompt' ||
        k == 'user_message') {
      return true;
    }
    if (json['chatVisible'] == false) return false;
    return json['chatVisible'] != false;
  }

  TimelineEventEntity toEntity() {
    return TimelineEventEntity(
      id: id,
      conversationId: conversationId,
      runId: runId,
      kind: kind,
      actor: TimelineActorX.parse(actor),
      summary: summary,
      payload: payload,
      createdAt:
          DateTime.tryParse(createdAt) ?? DateTime.fromMillisecondsSinceEpoch(0),
      chatVisible: chatVisible,
    );
  }
}
