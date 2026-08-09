import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/timeline_event.dart';

/// Chat bubble aligned with web transcript (user right / agent left).
class MessageBubble extends StatelessWidget {
  const MessageBubble({super.key, required this.message});

  final TimelineEventEntity message;

  @override
  Widget build(BuildContext context) {
    final isUser = message.actor == TimelineActor.user ||
        message.kind == 'user_prompt';
    final actorLabel = switch (message.actor) {
      TimelineActor.user => 'You',
      TimelineActor.grok => 'Grok',
      TimelineActor.codex => 'Codex',
      TimelineActor.orchestrator => 'UniChat',
      TimelineActor.system =>
        message.kind == 'final_reply' ? 'UniChat' : 'System',
    };

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 8),
      child: Row(
        mainAxisAlignment:
            isUser ? MainAxisAlignment.end : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Flexible(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: MediaQuery.sizeOf(context).width * 0.52,
              ),
              child: Column(
                crossAxisAlignment:
                    isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                children: [
                  Text(
                    actorLabel,
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: context.uni.muted,
                      letterSpacing: 0.02,
                    ),
                  ),
                  const SizedBox(height: 5),
                  DecoratedBox(
                    decoration: BoxDecoration(
                      color: isUser
                          ? context.uni.userMsgBg
                          : context.uni.systemBg,
                      borderRadius: BorderRadius.circular(UniPalette.radiusLg),
                      border: Border.all(color: context.uni.border),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 11,
                      ),
                      child: SelectableText(
                        message.summary,
                        style: GoogleFonts.outfit(
                          fontSize: 14,
                          height: 1.45,
                          color: context.uni.textSoft,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
