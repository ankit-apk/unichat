import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/entities/safety_state.dart';
import '../../domain/entities/workflow.dart';
import 'cast_strip.dart';
import 'safety_badge.dart';

/// Composer shell matching web: single Workflow picker + message + send.
class ComposerBar extends StatefulWidget {
  const ComposerBar({
    super.key,
    required this.text,
    required this.mode,
    required this.workflows,
    required this.workflowId,
    required this.recipeId,
    required this.castLabels,
    required this.safety,
    required this.sending,
    required this.onTextChanged,
    required this.onModeChanged,
    required this.onWorkflowChanged,
    required this.onRecipeChanged,
    required this.onSend,
  });

  final String text;
  final ConversationMode mode;
  final List<WorkflowEntity> workflows;
  final String? workflowId;
  final String recipeId;
  final List<String> castLabels;
  final SafetyState safety;
  final bool sending;
  final ValueChanged<String> onTextChanged;
  final ValueChanged<ConversationMode> onModeChanged;
  final ValueChanged<String?> onWorkflowChanged;
  final ValueChanged<String> onRecipeChanged;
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
    final recipeIds = <String>[
      'builtin.smart',
      'builtin.quick_qa',
      'builtin.plan_change',
      'builtin.ship_carefully',
      ...widget.workflows.map((w) => w.id),
    ];
    final currentRecipe = recipeIds.contains(widget.recipeId)
        ? widget.recipeId
        : 'builtin.smart';
    final isCustom = !currentRecipe.startsWith('builtin.');

    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 4, 24, 10),
      child: Column(
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              color: context.uni.composerBg,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: context.uni.border),
            ),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Focus(
                    onKeyEvent: _onKey,
                    child: TextField(
                      controller: _controller,
                      minLines: 2,
                      maxLines: 6,
                      enabled: !widget.sending,
                      onChanged: widget.onTextChanged,
                      style: GoogleFonts.outfit(
                        fontSize: 14,
                        color: context.uni.text,
                        height: 1.4,
                      ),
                      decoration: InputDecoration(
                        hintText: 'Message UniChat…',
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        contentPadding: EdgeInsets.zero,
                        hintStyle: GoogleFonts.outfit(
                          fontSize: 14,
                          color: context.uni.muted,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Flexible(
                        child: _PillDropdown<String>(
                          value: currentRecipe,
                          items: recipeIds,
                          labelOf: (id) {
                            switch (id) {
                              case 'builtin.smart':
                                return 'Smart';
                              case 'builtin.quick_qa':
                                return 'Quick Q&A';
                              case 'builtin.plan_change':
                                return 'Plan a change';
                              case 'builtin.ship_carefully':
                                return 'Ship carefully';
                              default:
                                final match = widget.workflows
                                    .where((w) => w.id == id)
                                    .toList();
                                return match.isNotEmpty
                                    ? '${match.first.name} (custom)'
                                    : id;
                            }
                          },
                          onChanged: widget.sending
                              ? null
                              : (id) {
                                  if (id != null) widget.onRecipeChanged(id);
                                },
                        ),
                      ),
                      const Spacer(),
                      _SendButton(
                        sending: widget.sending,
                        enabled: !widget.sending &&
                            widget.text.trim().isNotEmpty,
                        onPressed: widget.onSend,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          if (isCustom) CastStrip(labels: widget.castLabels),
          if (!isCustom)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  _builtinHint(currentRecipe),
                  style: GoogleFonts.outfit(
                    fontSize: 11,
                    color: context.uni.muted,
                  ),
                ),
              ),
            ),
          const SizedBox(height: 8),
          SafetyBadge(state: widget.safety),
        ],
      ),
    );
  }

  String _builtinHint(String id) {
    switch (id) {
      case 'builtin.quick_qa':
        return 'Quick Q&A · read-only';
      case 'builtin.plan_change':
        return 'Plan a change · tickets · read-only';
      case 'builtin.ship_carefully':
        return 'Ship carefully · isolation · review · Apply';
      default:
        return 'Smart · auto-routes each message';
    }
  }
}

class _PillDropdown<T> extends StatelessWidget {
  const _PillDropdown({
    required this.value,
    required this.items,
    required this.labelOf,
    required this.onChanged,
  });

  final T value;
  final List<T> items;
  final String Function(T) labelOf;
  final ValueChanged<T?>? onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: context.uni.panelSoft,
        borderRadius: BorderRadius.circular(UniPalette.radiusPill),
        border: Border.all(color: context.uni.border),
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<T>(
          value: value,
          isDense: true,
          isExpanded: true,
          icon: Icon(Icons.expand_more, size: 16, color: context.uni.muted),
          dropdownColor: context.uni.panel,
          style: GoogleFonts.outfit(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color: context.uni.textSoft,
          ),
          items: items
              .map(
                (m) => DropdownMenuItem(
                  value: m,
                  child: Text(labelOf(m), overflow: TextOverflow.ellipsis),
                ),
              )
              .toList(),
          onChanged: onChanged,
        ),
      ),
    );
  }
}

class _SendButton extends StatelessWidget {
  const _SendButton({
    required this.sending,
    required this.enabled,
    required this.onPressed,
  });

  final bool sending;
  final bool enabled;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: enabled ? context.uni.accent : context.uni.panelActive,
      shape: const CircleBorder(),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: enabled ? onPressed : null,
        child: SizedBox(
          width: 36,
          height: 36,
          child: Center(
            child: sending
                ? SizedBox(
                    width: 14,
                    height: 14,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: context.uni.text,
                    ),
                  )
                : Icon(
                    Icons.arrow_upward_rounded,
                    size: 18,
                    color: enabled ? context.uni.text : context.uni.muted,
                  ),
          ),
        ),
      ),
    );
  }
}
