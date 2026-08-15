import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:collection/collection.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/entities/agent_profile.dart';
import '../../domain/entities/safety_state.dart';
import '../../domain/entities/workflow.dart';

/// Composer with inline Selectors -> Message Box -> Send Button.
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
    required this.agents,
    required this.proposer,
    required this.reviewer,
    required this.onProposerChanged,
    required this.onReviewerChanged,
    required this.clarifyFirst,
    required this.onClarifyChanged,
    this.onStop,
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
  final List<AgentProfileEntity> agents;
  final AgentSelectionEntity proposer;
  final AgentSelectionEntity? reviewer;
  final ValueChanged<AgentSelectionEntity> onProposerChanged;
  final ValueChanged<AgentSelectionEntity> onReviewerChanged;
  final bool clarifyFirst;
  final ValueChanged<bool> onClarifyChanged;
  final VoidCallback? onStop;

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
    final isEnter =
        event.logicalKey == LogicalKeyboardKey.enter ||
        event.logicalKey == LogicalKeyboardKey.numpadEnter;
    if (isEnter && !HardwareKeyboard.instance.isShiftPressed) {
      widget.onSend();
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  List<_SeatChoice> _seatChoices(List<AgentProfileEntity> agents) {
    final out = <_SeatChoice>[];
    for (final agent in agents.where((agent) => agent.enabled)) {
      final configured = agent.configDefaults['model']?.toString();
      final models = [...agent.models];
      if (configured != null &&
          configured.isNotEmpty &&
          !models.any((model) => model.id == configured)) {
        models.insert(
          0,
          AgentModelChoiceEntity(id: configured, name: configured),
        );
      }
      if (models.isEmpty) {
        final model = configured ?? agent.defaultModel;
        out.add(
          _SeatChoice(
            selection: AgentSelectionEntity(agentId: agent.id, model: model),
            label: model == null || model.isEmpty
                ? agent.name
                : '${agent.name} · $model',
          ),
        );
        continue;
      }
      for (final model in models) {
        out.add(
          _SeatChoice(
            selection: AgentSelectionEntity(agentId: agent.id, model: model.id),
            label: '${agent.name} · ${model.name}',
          ),
        );
      }
    }
    return out;
  }

  String? _selectedSeatKey(
    List<_SeatChoice> choices,
    AgentSelectionEntity? selection,
  ) {
    if (choices.isEmpty) return null;
    if (selection != null) {
      for (final choice in choices) {
        if (choice.selection.agentId == selection.agentId &&
            (selection.model == null ||
                choice.selection.model == selection.model)) {
          return choice.key;
        }
      }
      for (final choice in choices) {
        if (choice.selection.agentId == selection.agentId) return choice.key;
      }
    }
    return choices.first.key;
  }

  String _shortSeat(List<_SeatChoice> choices, AgentSelectionEntity? selection) {
    final key = _selectedSeatKey(choices, selection);
    final choice = choices.where((item) => item.key == key).firstOrNull;
    return formatSeatShortLabel(
      choice?.label,
      selection == null ? 'Reviewer' : 'Proposer',
    );
  }

  @override
  Widget build(BuildContext context) {
    final builtins = const [
      'builtin.quick_qa',
      'builtin.plan_change',
    ];
    final recipeIds = builtins;
    final currentRecipe = recipeIds.contains(widget.recipeId)
        ? widget.recipeId
        : 'builtin.quick_qa';
    final seatChoices = _seatChoices(widget.agents);
    final proposerKey = _selectedSeatKey(seatChoices, widget.proposer);
    final uni = context.uni;

    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 6, 24, 12),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        decoration: BoxDecoration(
          color: uni.composerBg,
          borderRadius: BorderRadius.circular(UniPalette.radiusXl),
          border: Border.all(color: uni.borderStrong),
        ),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            // 1. Selectors on Left: Mode Dropdown + Model Dropdown
            _WorkflowPill(
              value: currentRecipe,
              builtins: builtins,
              workflows: widget.workflows,
              enabled: !widget.sending,
              onChanged: widget.onRecipeChanged,
            ),
            const SizedBox(width: 6),
            _ModelPill(
              proposer: _shortSeat(
                seatChoices,
                widget.proposer,
              ),
              choices: seatChoices,
              selectedKey: proposerKey,
              enabled: !widget.sending,
              onSelected: (key) {
                final choice = seatChoices
                    .where((item) => item.key == key)
                    .firstOrNull;
                if (choice != null) {
                  widget.onProposerChanged(choice.selection);
                }
              },
            ),
            const SizedBox(width: 8),
            Container(
              width: 1,
              height: 22,
              color: uni.borderSoft,
            ),
            const SizedBox(width: 8),

            // 2. Message Box (Expanded)
            Expanded(
              child: Focus(
                onKeyEvent: _onKey,
                child: TextField(
                  controller: _controller,
                  minLines: 1,
                  maxLines: 5,
                  enabled: !widget.sending,
                  onChanged: widget.onTextChanged,
                  style: GoogleFonts.outfit(
                    fontSize: 14,
                    color: uni.text,
                    height: 1.4,
                  ),
                  decoration: InputDecoration(
                    hintText:
                        'Ask anything, design a plan, or describe changes to implement…',
                    isDense: true,
                    filled: false,
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    contentPadding: const EdgeInsets.symmetric(vertical: 4),
                    hintStyle: GoogleFonts.outfit(
                      fontSize: 13.5,
                      color: uni.muted,
                    ),
                  ),
                ),
              ),
            ),

            // 3. Right side: Options + ⌘↵ hint + Send button
            const SizedBox(width: 8),
            _OptionsPill(
              clarifyFirst: widget.clarifyFirst,
              enabled: !widget.sending,
              onClarifyChanged: widget.onClarifyChanged,
            ),
            const SizedBox(width: 6),
            Text(
              '⌘↵ to send',
              style: GoogleFonts.outfit(
                fontSize: 11,
                color: uni.muted,
              ),
            ),
            if (widget.sending && widget.onStop != null) ...[
              const SizedBox(width: 8),
              TextButton(
                onPressed: widget.onStop,
                child: Text(
                  'Stop',
                  style: GoogleFonts.outfit(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: uni.danger,
                  ),
                ),
              ),
            ],
            const SizedBox(width: 8),
            _SendButton(
              sending: widget.sending,
              enabled:
                  !widget.sending && widget.text.trim().isNotEmpty,
              onPressed: widget.onSend,
            ),
          ],
        ),
      ),
    );
  }
}

String recipeLabel(String id, List<WorkflowEntity> workflows) {
  switch (id) {
    case 'builtin.plan_change':
      return 'Plan';
    case 'builtin.ship_carefully':
      return 'Ship';
    case 'builtin.smart':
      return 'Smart';
    default:
      return 'Ask';
  }
}

IconData recipeIcon(String id) {
  switch (id) {
    case 'builtin.plan_change':
      return Icons.assignment_outlined;
    case 'builtin.ship_carefully':
      return Icons.rocket_launch_outlined;
    case 'builtin.smart':
      return Icons.bolt_rounded;
    default:
      return Icons.chat_bubble_outline_rounded;
  }
}

String formatSeatShortLabel(String? label, String fallback) {
  if (label == null || label.trim().isEmpty) return fallback;
  final str = label.trim();
  if (RegExp(r'grok', caseSensitive: false).hasMatch(str)) {
    final version = RegExp(r'(\d+\.\d+)').firstMatch(str)?.group(1);
    return version == null ? 'Grok' : 'Grok $version';
  }
  if (RegExp(r'codex', caseSensitive: false).hasMatch(str)) return 'Codex';
  if (RegExp(r'claude', caseSensitive: false).hasMatch(str)) return 'Claude';
  if (RegExp(r'gemini', caseSensitive: false).hasMatch(str)) return 'Gemini';
  final parts = str.split(RegExp(r'[·•\-]'));
  final head = parts.first.trim();
  if (head.isEmpty) return fallback;
  return head.length <= 14 ? head : head.substring(0, 14);
}

class _SeatChoice {
  const _SeatChoice({required this.selection, required this.label});

  final AgentSelectionEntity selection;
  final String label;

  String get key => '${selection.agentId}\u0000${selection.model ?? ''}';
}

class _WorkflowPill extends StatelessWidget {
  const _WorkflowPill({
    required this.value,
    required this.builtins,
    required this.workflows,
    required this.enabled,
    required this.onChanged,
  });

  final String value;
  final List<String> builtins;
  final List<WorkflowEntity> workflows;
  final bool enabled;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return PopupMenuButton<String>(
      enabled: enabled,
      tooltip: 'How this prompt is handled',
      onSelected: onChanged,
      color: uni.panel,
      itemBuilder: (context) => [
        for (final id in builtins)
          PopupMenuItem(
            value: id,
            child: Row(
              children: [
                Icon(recipeIcon(id), size: 16, color: uni.textSoft),
                const SizedBox(width: 8),
                Text(recipeLabel(id, workflows)),
              ],
            ),
          ),
      ],
      child: _PillChrome(
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(recipeIcon(value), size: 14, color: uni.mutedStrong),
            const SizedBox(width: 5),
            Text(
              recipeLabel(value, workflows),
              style: GoogleFonts.outfit(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: uni.text,
              ),
            ),
            const SizedBox(width: 4),
            Icon(Icons.expand_more_rounded, size: 14, color: uni.muted),
          ],
        ),
      ),
    );
  }
}

class _ModelPill extends StatelessWidget {
  const _ModelPill({
    required this.proposer,
    required this.choices,
    required this.selectedKey,
    required this.enabled,
    required this.onSelected,
  });

  final String proposer;
  final List<_SeatChoice> choices;
  final String? selectedKey;
  final bool enabled;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return PopupMenuButton<String>(
      enabled: enabled,
      tooltip: 'Initial model',
      onSelected: onSelected,
      color: uni.panel,
      constraints: const BoxConstraints(minWidth: 220, maxWidth: 360),
      itemBuilder: (context) => [
        PopupMenuItem<String>(
          enabled: false,
          child: Text(
            'Initial model',
            style: GoogleFonts.outfit(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: uni.muted,
            ),
          ),
        ),
        for (final choice in choices)
          CheckedPopupMenuItem<String>(
            value: choice.key,
            checked: choice.key == selectedKey,
            child: Text(choice.label, overflow: TextOverflow.ellipsis),
          ),
      ],
      child: _PillChrome(
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.bolt_rounded, size: 14, color: Color(0xFFA5B4FC)),
            const SizedBox(width: 4),
            Text(
              proposer,
              style: GoogleFonts.outfit(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: uni.textSoft,
              ),
            ),
            const SizedBox(width: 3),
            Icon(Icons.expand_more_rounded, size: 14, color: uni.muted),
          ],
        ),
      ),
    );
  }
}

class _OptionsPill extends StatelessWidget {
  const _OptionsPill({
    required this.clarifyFirst,
    required this.enabled,
    required this.onClarifyChanged,
  });

  final bool clarifyFirst;
  final bool enabled;
  final ValueChanged<bool> onClarifyChanged;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return PopupMenuButton<bool>(
      enabled: enabled,
      tooltip: 'Prompt options',
      onSelected: onClarifyChanged,
      color: uni.panel,
      itemBuilder: (context) => [
        CheckedPopupMenuItem<bool>(
          value: !clarifyFirst,
          checked: clarifyFirst,
          child: const Text('Clarify requirements first'),
        ),
      ],
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
        child: Text(
          '⚙ Options',
          style: GoogleFonts.outfit(
            fontSize: 11.5,
            color: clarifyFirst ? uni.accent : uni.muted,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
    );
  }
}

class _PillChrome extends StatelessWidget {
  const _PillChrome({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 28,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(
        color: context.uni.panelSoft,
        borderRadius: BorderRadius.circular(UniPalette.radiusPill),
        border: Border.all(color: context.uni.border),
      ),
      alignment: Alignment.center,
      child: child,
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
    return Tooltip(
      message: 'Send message (⌘↵)',
      child: Opacity(
        opacity: enabled ? 1 : 0.35,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: enabled ? onPressed : null,
            child: Container(
              width: 30,
              height: 30,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: UniPalette.sendGradient,
                ),
              ),
              child: Center(
                child: sending
                    ? const SizedBox(
                        width: 12,
                        height: 12,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(
                        Icons.arrow_upward_rounded,
                        size: 16,
                        color: Colors.white,
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
