import 'package:flutter/material.dart';

import '../../domain/entities/timeline_event.dart';

class MessageBubble extends StatelessWidget {
  const MessageBubble({super.key, required this.message});

  final TimelineEventEntity message;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isUser = message.actor == TimelineActor.user;
    final align =
        isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start;
    final bg = isUser
        ? theme.colorScheme.primary.withValues(alpha: 0.18)
        : theme.colorScheme.surface;
    final border = isUser
        ? theme.colorScheme.primary.withValues(alpha: 0.35)
        : theme.colorScheme.outline;

    final actorLabel = switch (message.actor) {
      TimelineActor.user => 'You',
      TimelineActor.grok => 'Grok',
      TimelineActor.codex => 'Codex',
      TimelineActor.orchestrator => 'Orchestrator',
      TimelineActor.system => 'System',
    };

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: Column(
        crossAxisAlignment: align,
        children: [
          Text(
            actorLabel,
            style: theme.textTheme.labelSmall?.copyWith(
              color: theme.colorScheme.onSurface.withValues(alpha: 0.5),
            ),
          ),
          const SizedBox(height: 4),
          ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: MediaQuery.sizeOf(context).width * 0.55,
            ),
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: border),
              ),
              child: Padding(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: SelectableText(
                  message.summary,
                  style: theme.textTheme.bodyMedium,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
