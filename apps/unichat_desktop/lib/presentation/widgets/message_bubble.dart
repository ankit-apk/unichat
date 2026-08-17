import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_highlight/flutter_highlight.dart';
import 'package:flutter_highlight/themes/atom-one-dark.dart';
import 'package:flutter_highlight/themes/github.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:markdown/markdown.dart' as md;
import 'package:url_launcher/url_launcher.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/plan.dart';
import '../../domain/entities/timeline_event.dart';
import '../bloc/tickets/tickets_cubit.dart';
import 'ticket_ops_view.dart';

/// Chat bubble aligned with web transcript (user right / agent left).
///
/// User messages render as plain [SelectableText]. Agent / system / final_reply
/// content uses [MarkdownBody] with fenced-code syntax highlighting.
class MessageBubble extends StatelessWidget {
  const MessageBubble({super.key, required this.message});

  final TimelineEventEntity message;

  @override
  Widget build(BuildContext context) {
    final isUser =
        message.actor == TimelineActor.user || message.kind == 'user_prompt';
    final namedAgent = message.payload?['agentName']?.toString();
    final actorLabel = switch (message.actor) {
      TimelineActor.user => 'You',
      TimelineActor.grok => 'Grok',
      TimelineActor.codex => 'Codex',
      TimelineActor.agent => namedAgent ?? 'Agent',
      TimelineActor.orchestrator => 'UniChat',
      TimelineActor.system =>
        message.kind == 'final_reply' ? 'UniChat' : 'System',
    };

    final text = message.displayText;
    final hasText = text.trim().isNotEmpty;

    final isSystem =
        message.actor == TimelineActor.system ||
        message.actor == TimelineActor.orchestrator;
    final uni = context.uni;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 10),
      child: Align(
        alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: Column(
            crossAxisAlignment: isUser
                ? CrossAxisAlignment.end
                : CrossAxisAlignment.start,
            children: [
              Text(
                actorLabel,
                style: GoogleFonts.outfit(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: isUser ? uni.muted : uni.textSoft,
                ),
              ),
              const SizedBox(height: 5),
              if (!hasText)
                const SizedBox.shrink()
              else if (isUser)
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: uni.userMsgBg,
                    borderRadius: const BorderRadius.only(
                      topLeft: Radius.circular(12),
                      topRight: Radius.circular(12),
                      bottomLeft: Radius.circular(12),
                      bottomRight: Radius.circular(4),
                    ),
                    border: Border.all(color: uni.borderSoft),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 9,
                    ),
                    child: _UserMessageBody(text: text),
                  ),
                )
              else if (isSystem)
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: uni.systemBg,
                    borderRadius: BorderRadius.circular(UniPalette.radius),
                    border: Border.all(color: uni.border),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    child: Text(
                      text,
                      style: GoogleFonts.outfit(
                        fontSize: 12,
                        height: 1.4,
                        color: uni.muted,
                      ),
                    ),
                  ),
                )
              else
                _AgentMarkdownBody(text: text),
            ],
          ),
        ),
      ),
    );
  }
}

class _UserMessageBody extends StatelessWidget {
  const _UserMessageBody({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return SelectableText(
      text,
      style: GoogleFonts.outfit(
        fontSize: 14,
        height: 1.45,
        color: context.uni.textSoft,
      ),
    );
  }
}

class _AgentMarkdownBody extends StatelessWidget {
  const _AgentMarkdownBody({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    List<PlanTicketEntity> boardTickets = const [];
    try {
      boardTickets =
          context.watch<TicketsCubit>().state.plan?.tickets ?? const [];
    } catch (_) {}
    final wholeTickets = ParsedTicketItem.tryParse(text);
    if (wholeTickets != null && wholeTickets.isNotEmpty) {
      return TicketOpsView(
        tickets: wholeTickets,
        rawJson: text,
        boardTickets: boardTickets,
      );
    }

    final uni = context.uni;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bodyStyle = GoogleFonts.outfit(
      fontSize: 14,
      height: 1.45,
      color: uni.textSoft,
    );
    final monoStyle = GoogleFonts.robotoMono(
      fontSize: 12.5,
      height: 1.45,
      color: uni.textSoft,
    );

    return MarkdownBody(
      data: text,
      selectable: true,
      softLineBreak: true,
      styleSheet: MarkdownStyleSheet(
        p: bodyStyle,
        pPadding: const EdgeInsets.only(bottom: 6),
        h1: bodyStyle.copyWith(fontSize: 20, fontWeight: FontWeight.w700),
        h1Padding: const EdgeInsets.only(top: 4, bottom: 6),
        h2: bodyStyle.copyWith(fontSize: 17, fontWeight: FontWeight.w700),
        h2Padding: const EdgeInsets.only(top: 4, bottom: 5),
        h3: bodyStyle.copyWith(fontSize: 15, fontWeight: FontWeight.w600),
        h3Padding: const EdgeInsets.only(top: 2, bottom: 4),
        h4: bodyStyle.copyWith(fontSize: 14, fontWeight: FontWeight.w600),
        h5: bodyStyle.copyWith(fontSize: 13, fontWeight: FontWeight.w600),
        h6: bodyStyle.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600),
        em: bodyStyle.copyWith(fontStyle: FontStyle.italic),
        strong: bodyStyle.copyWith(fontWeight: FontWeight.w700),
        del: bodyStyle.copyWith(decoration: TextDecoration.lineThrough),
        a: bodyStyle.copyWith(
          color: uni.accent,
          decoration: TextDecoration.underline,
          decorationColor: uni.accent.withValues(alpha: 0.55),
        ),
        code: monoStyle.copyWith(
          backgroundColor: uni.panelActive,
          fontSize: 12.5,
        ),
        blockquote: bodyStyle.copyWith(color: uni.mutedStrong),
        blockquotePadding: const EdgeInsets.fromLTRB(12, 6, 10, 6),
        blockquoteDecoration: BoxDecoration(
          color: uni.panelSoft,
          borderRadius: BorderRadius.circular(6),
          border: Border(
            left: BorderSide(
              color: uni.accent.withValues(alpha: 0.65),
              width: 3,
            ),
          ),
        ),
        listBullet: bodyStyle,
        listIndent: 22,
        blockSpacing: 8,
        // HighlightView owns fenced-block chrome; keep pre wrapper neutral.
        codeblockPadding: EdgeInsets.zero,
        codeblockDecoration: const BoxDecoration(),
        tableHead: bodyStyle.copyWith(fontWeight: FontWeight.w600),
        tableBody: bodyStyle,
        tableBorder: TableBorder.all(color: uni.border, width: 1),
        tableCellsPadding: const EdgeInsets.symmetric(
          horizontal: 8,
          vertical: 5,
        ),
        tableCellsDecoration: BoxDecoration(color: uni.panelSoft),
        horizontalRuleDecoration: BoxDecoration(
          border: Border(top: BorderSide(color: uni.border, width: 1)),
        ),
      ),
      builders: <String, MarkdownElementBuilder>{
        'code': _CodeHighlightBuilder(
          isDark: isDark,
          boardTickets: boardTickets,
        ),
      },
      onTapLink: (linkText, href, title) => _openExternalLink(href),
    );
  }
}

Future<void> _openExternalLink(String? href) async {
  if (href == null || href.isEmpty) return;
  final uri = Uri.tryParse(href);
  if (uri == null) return;
  try {
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  } catch (_) {
    // Ignore launch failures (unsupported scheme, missing handler, etc.).
  }
}

/// Renders inline `code` and fenced ``` blocks with [HighlightView] or [TicketOpsView].
class _CodeHighlightBuilder extends MarkdownElementBuilder {
  _CodeHighlightBuilder({required this.isDark, this.boardTickets = const []});

  final bool isDark;
  final List<PlanTicketEntity> boardTickets;

  static const _languageAliases = <String, String>{
    'js': 'javascript',
    'ts': 'typescript',
    'tsx': 'typescript',
    'jsx': 'javascript',
    'py': 'python',
    'rb': 'ruby',
    'sh': 'bash',
    'shell': 'bash',
    'zsh': 'bash',
    'yml': 'yaml',
    'golang': 'go',
    'c++': 'cpp',
    'c#': 'cs',
    'csharp': 'cs',
    'kt': 'kotlin',
    'rs': 'rust',
    'objective-c': 'objectivec',
    'objc': 'objectivec',
    'plaintext': 'plaintext',
    'text': 'plaintext',
  };

  @override
  Widget? visitElementAfterWithContext(
    BuildContext context,
    md.Element element,
    TextStyle? preferredStyle,
    TextStyle? parentStyle,
  ) {
    final source = element.textContent;
    if (source.isEmpty) return const SizedBox.shrink();

    final language = _languageOf(element);
    final isBlock =
        language != null || source.contains('\n') || source.contains('\r');

    if (isBlock) {
      final parsedTickets = ParsedTicketItem.tryParse(source);
      if (parsedTickets != null && parsedTickets.isNotEmpty) {
        return TicketOpsView(
          tickets: parsedTickets,
          rawJson: source,
          boardTickets: boardTickets,
        );
      }
    }

    if (!isBlock) {
      final uni = context.uni;
      final style =
          (preferredStyle ??
                  GoogleFonts.robotoMono(
                    fontSize: 12.5,
                    height: 1.4,
                    color: uni.textSoft,
                  ))
              .copyWith(backgroundColor: Colors.transparent);
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
        decoration: BoxDecoration(
          color: uni.panelActive,
          borderRadius: BorderRadius.circular(4),
        ),
        child: Text(source, style: style),
      );
    }

    final theme = isDark ? atomOneDarkTheme : githubTheme;
    final rootBg =
        theme['root']?.backgroundColor ??
        (isDark ? const Color(0xFF282C34) : const Color(0xFFF8F8F8));

    // HighlightView requires a non-null language; bare fences / multi-line
    // blocks without a tag must not crash the transcript.
    final highlightLang = (language == null || language.isEmpty)
        ? 'plaintext'
        : language;

    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: ColoredBox(
        color: rootBg,
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: HighlightView(
            source,
            language: highlightLang,
            theme: theme,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            textStyle: GoogleFonts.robotoMono(fontSize: 12.5, height: 1.5),
          ),
        ),
      ),
    );
  }

  String? _languageOf(md.Element element) {
    final className = element.attributes['class'];
    if (className == null || className.isEmpty) return null;
    // GFM: class="language-dart" (may include extra tokens).
    final match = RegExp(r'language-([A-Za-z0-9_+\-#]+)').firstMatch(className);
    if (match == null) return null;
    final raw = match.group(1)!.toLowerCase();
    return _languageAliases[raw] ?? raw;
  }
}
