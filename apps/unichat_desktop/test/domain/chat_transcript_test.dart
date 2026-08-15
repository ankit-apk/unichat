import 'package:flutter_test/flutter_test.dart';
import 'package:unichat_desktop/domain/entities/timeline_event.dart';

void main() {
  TimelineEventEntity evt({
    required String kind,
    TimelineActor actor = TimelineActor.system,
    bool chatVisible = true,
    String summary = 'hi',
    Map<String, dynamic>? payload,
  }) {
    return TimelineEventEntity(
      id: '1',
      conversationId: 'c',
      kind: kind,
      actor: actor,
      summary: summary,
      payload: payload,
      createdAt: DateTime(2026),
      chatVisible: chatVisible,
    );
  }

  test('final_reply is chat transcript even if actor is grok', () {
    expect(
      isChatTranscriptEvent(
        evt(kind: 'final_reply', actor: TimelineActor.grok),
      ),
      isTrue,
    );
  });

  test('workflow_step is not chat transcript', () {
    expect(
      isChatTranscriptEvent(
        evt(kind: 'workflow_step', actor: TimelineActor.orchestrator),
      ),
      isFalse,
    );
  });

  test('displayText prefers payload fullText', () {
    final e = evt(
      kind: 'final_reply',
      summary: 'truncated…',
      payload: {'fullText': 'full agent answer'},
    );
    expect(displayTextForEvent(e), 'full agent answer');
  });

  test('review_reply shows formatted fullText not a truncated summary', () {
    final e = evt(
      kind: 'review_reply',
      actor: TimelineActor.agent,
      summary: 'aligned: ok',
      payload: {
        'fullText': '**Looks solid.** The Go path is right.\n\n- **low:** Mention wrapping',
      },
    );
    expect(displayTextForEvent(e), contains('Looks solid'));
    expect(displayTextForEvent(e), isNot(contains('"status"')));
  });

  test('review_reply is a reviewer chat bubble', () {
    expect(
      isChatTranscriptEvent(
        evt(kind: 'review_reply', actor: TimelineActor.agent),
      ),
      isTrue,
    );
  });
}
