import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/conversation.dart';
import 'mode_labels.dart';

/// Session row matching web `.session-list` item.
class ConversationTile extends StatefulWidget {
  const ConversationTile({
    super.key,
    required this.conversation,
    required this.selected,
    required this.onTap,
  });

  final ConversationEntity conversation;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<ConversationTile> createState() => _ConversationTileState();
}

class _ConversationTileState extends State<ConversationTile> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final c = widget.conversation;
    final bg = widget.selected
        ? context.uni.panelActive
        : _hover
            ? context.uni.panelHover
            : Colors.transparent;

    return MouseRegion(
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: Material(
        color: bg,
        borderRadius: BorderRadius.circular(UniPalette.radius),
        child: InkWell(
          onTap: widget.onTap,
          borderRadius: BorderRadius.circular(UniPalette.radius),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  c.title.isEmpty ? 'Untitled' : c.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.outfit(
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                    height: 1.3,
                    color: context.uni.text,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  _metaLine(c),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.outfit(
                    fontSize: 11,
                    color: context.uni.muted,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  String _metaLine(ConversationEntity c) {
    final mode = conversationModeLabel(c.mode);
    final folder = c.folder.split(RegExp(r'[/\\]')).where((s) => s.isNotEmpty);
    final leaf = folder.isEmpty ? '' : folder.last;
    if (leaf.isEmpty) return mode;
    return '$mode · $leaf';
  }
}
