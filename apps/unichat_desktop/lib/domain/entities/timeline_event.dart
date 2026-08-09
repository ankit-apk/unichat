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

/// Kinds that belong in the chat transcript (mirrors web `CHAT_KINDS`).
const chatTranscriptKinds = {
  'user_prompt',
  'user_message',
  'final_reply',
  'draft_reply',
  'failed',
  'apply_conflict',
  'quarantined',
  'session_reset',
  'cancelled',
  'canceled',
  'synthesis',
  'awaiting_approval',
  'error',
};

/// Whether this event should appear in the chat list (not only the run card).
bool isChatTranscriptEvent(TimelineEventEntity e) {
  final kind = e.kind.toLowerCase();
  if (chatTranscriptKinds.contains(kind)) return true;
  // Explicit server flag still respected for optional kinds.
  if (e.chatVisible &&
      (kind == 'mode' ||
          kind == 'plan_ready' ||
          kind == 'ticket_progress' ||
          kind == 'workflow_start')) {
    return true;
  }
  // Never show process-only steps as chat bubbles.
  if (kind.contains('workflow_step') ||
      kind == 'mission_stage' ||
      kind == 'gates' ||
      kind == 'patch_bundle' ||
      kind == 'review_done' ||
      kind == 'testing' ||
      kind == 'edit_done') {
    return false;
  }
  return e.chatVisible &&
      (e.actor == TimelineActor.user ||
          kind == 'final_reply' ||
          kind == 'draft_reply');
}

/// Prefer full agent text over truncated summary when present.
String displayTextForEvent(TimelineEventEntity e) {
  final p = e.payload;
  if (p != null) {
    final full = p['fullText'] ?? p['full_text'] ?? p['text'];
    if (full is String && full.trim().isNotEmpty) return full;
  }
  return e.summary;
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

  String get displayText => displayTextForEvent(this);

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
