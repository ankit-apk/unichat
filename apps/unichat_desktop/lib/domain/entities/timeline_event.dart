import 'package:equatable/equatable.dart';

/// Actor that produced a timeline row.
enum TimelineActor {
  user,
  grok,
  codex,
  system,
  orchestrator,
}

extension TimelineActorX on TimelineActor {
  String get apiValue => name;

  static TimelineActor parse(String? raw) {
    return TimelineActor.values.firstWhere(
      (a) => a.name == raw,
      orElse: () => TimelineActor.system,
    );
  }
}

/// One row on the conversation / run timeline (server NDJSON or history).
class TimelineEventEntity extends Equatable {
  const TimelineEventEntity({
    required this.id,
    required this.conversationId,
    this.runId,
    required this.kind,
    required this.actor,
    required this.summary,
    this.payload,
    required this.createdAt,
    this.chatVisible = true,
  });

  final String id;
  final String conversationId;
  final String? runId;

  /// Server kind string (`user_message`, `workflow_step`, `completed`, …).
  final String kind;
  final TimelineActor actor;
  final String summary;
  final Map<String, dynamic>? payload;
  final DateTime createdAt;

  /// When false, UI should keep the event on the run card only (not chat).
  final bool chatVisible;

  TimelineEventEntity copyWith({
    String? id,
    String? conversationId,
    String? runId,
    String? kind,
    TimelineActor? actor,
    String? summary,
    Map<String, dynamic>? payload,
    DateTime? createdAt,
    bool? chatVisible,
  }) {
    return TimelineEventEntity(
      id: id ?? this.id,
      conversationId: conversationId ?? this.conversationId,
      runId: runId ?? this.runId,
      kind: kind ?? this.kind,
      actor: actor ?? this.actor,
      summary: summary ?? this.summary,
      payload: payload ?? this.payload,
      createdAt: createdAt ?? this.createdAt,
      chatVisible: chatVisible ?? this.chatVisible,
    );
  }

  @override
  List<Object?> get props => [
        id,
        conversationId,
        runId,
        kind,
        actor,
        summary,
        payload,
        createdAt,
        chatVisible,
      ];
}
