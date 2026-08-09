import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../domain/entities/conversation.dart';
import '../../domain/entities/safety_state.dart';
import '../../domain/entities/workflow.dart';
import 'cast_strip.dart';
import 'mode_labels.dart';
import 'safety_badge.dart';

class ComposerBar extends StatefulWidget {
  const ComposerBar({
    super.key,
    required this.text,
    required this.mode,
    required this.workflows,
    required this.workflowId,
    required this.castLabels,
    required this.safety,
    required this.sending,
    required this.onTextChanged,
    required this.onModeChanged,
    required this.onWorkflowChanged,
    required this.onSend,
  });

  final String text;
  final ConversationMode mode;
  final List<WorkflowEntity> workflows;
  final String? workflowId;
  final List<String> castLabels;
  final SafetyState safety;
  final bool sending;
  final ValueChanged<String> onTextChanged;
  final ValueChanged<ConversationMode> onModeChanged;
  final ValueChanged<String?> onWorkflowChanged;
  final VoidCallback onSend;

  @override
  State<ComposerBar> createState() => _ComposerBarState();
}

class _ComposerBarState extends State<ComposerBar> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.text);
  }

  @override
  void didUpdateWidget(covariant ComposerBar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.text != _controller.text) {
      _controller.value = TextEditingValue(
        text: widget.text,
        selection: TextSelection.collapsed(offset: widget.text.length),
      );
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  KeyEventResult _onKey(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent) return KeyEventResult.ignored;
    final isEnter = event.logicalKey == LogicalKeyboardKey.enter ||
        event.logicalKey == LogicalKeyboardKey.numpadEnter;
    if (isEnter &&
        !HardwareKeyboard.instance.isShiftPressed &&
        !HardwareKeyboard.instance.isControlPressed &&
        !HardwareKeyboard.instance.isMetaPressed) {
      widget.onSend();
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final modes = <ConversationMode>[
      ConversationMode.auto,
      ConversationMode.ask,
      ConversationMode.plan,
      ConversationMode.execute,
      if (widget.workflows.isNotEmpty) ConversationMode.workflow,
    ];
    final current = modes.contains(widget.mode.canonical)
        ? widget.mode.canonical
        : ConversationMode.auto;

    return Container(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        border: Border(top: BorderSide(color: theme.colorScheme.outline)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              DropdownButtonHideUnderline(
                child: DropdownButton<ConversationMode>(
                  value: current,
                  items: modes
                      .map(
                        (m) => DropdownMenuItem(
                          value: m,
                          child: Text(conversationModeLabel(m)),
                        ),
                      )
                      .toList(),
                  onChanged: widget.sending
                      ? null
                      : (m) {
                          if (m != null) widget.onModeChanged(m);
                        },
                ),
              ),
              if (widget.mode.canonical == ConversationMode.workflow ||
                  widget.workflows.isNotEmpty) ...[
                const SizedBox(width: 12),
                Expanded(
                  child: DropdownButtonHideUnderline(
                    child: DropdownButton<String?>(
                      isExpanded: true,
                      hint: const Text('Team recipe'),
                      value: widget.workflowId,
                      items: [
                        const DropdownMenuItem<String?>(
                          value: null,
                          child: Text('No recipe'),
                        ),
                        ...widget.workflows.map(
                          (w) => DropdownMenuItem<String?>(
                            value: w.id,
                            child: Text(
                              w.name,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                      ],
                      onChanged: widget.sending
                          ? null
                          : widget.onWorkflowChanged,
                    ),
                  ),
                ),
              ] else
                const Spacer(),
            ],
          ),
          if (widget.mode.canonical == ConversationMode.workflow)
            CastStrip(labels: widget.castLabels),
          const SizedBox(height: 8),
          Focus(
            onKeyEvent: _onKey,
            child: TextField(
              controller: _controller,
              minLines: 2,
              maxLines: 6,
              enabled: !widget.sending,
              onChanged: widget.onTextChanged,
              decoration: const InputDecoration(
                hintText:
                    'Message UniChat… (Enter to send, Shift+Enter newline)',
              ),
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              SafetyBadge(state: widget.safety),
              const Spacer(),
              FilledButton.icon(
                onPressed: widget.sending || widget.text.trim().isEmpty
                    ? null
                    : widget.onSend,
                icon: widget.sending
                    ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.send, size: 16),
                label: Text(widget.sending ? 'Sending…' : 'Send'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
