import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/entities/workflow.dart';
import '../bloc/chat/chat_cubit.dart';
import '../bloc/connection/connection_cubit.dart';
import '../bloc/conversations/conversations_cubit.dart';
import '../bloc/run/run_cubit.dart';
import '../bloc/settings/settings_cubit.dart';
import '../bloc/theme/theme_cubit.dart';
import '../widgets/composer_bar.dart';
import '../widgets/conversation_tile.dart';
import '../widgets/message_bubble.dart';
import '../widgets/run_summary_card.dart';

/// Desktop shell matching web `super-shell`: left-rail | center-stage | right-rail.
class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  final _search = TextEditingController();
  String _query = '';
  bool _rightOpen = false;
  bool _projectOpen = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await context.read<ConnectionCubit>().bootstrap();
      if (!mounted) return;
      if (context.read<ConnectionCubit>().state.connected) {
        await context.read<ConversationsCubit>().load();
        if (!mounted) return;
        await context.read<SettingsCubit>().load();
      }
    });
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _newChat() async {
    final settings = context.read<SettingsCubit>().state;
    final folderController = TextEditingController(
      text: settings.settings.defaultFolder,
    );
    final titleController = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: context.uni.panel,
        title: Text('New chat', style: GoogleFonts.outfit(fontWeight: FontWeight.w700)),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: folderController,
                decoration: const InputDecoration(
                  labelText: 'Project folder',
                  hintText: '/absolute/path/to/repo',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: titleController,
                decoration: const InputDecoration(
                  labelText: 'Title (optional)',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Create'),
          ),
        ],
      ),
    );

    if (ok != true || !mounted) return;
    final folder = folderController.text.trim();
    if (folder.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Folder is required')),
      );
      return;
    }
    final conv = await context.read<ConversationsCubit>().create(
          folder: folder,
          title: titleController.text.trim().isEmpty
              ? null
              : titleController.text.trim(),
        );
    if (conv != null && mounted) {
      await context.read<ChatCubit>().openConversation(conv);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.uni.bg,
      body: Row(
        children: [
          _LeftRail(
            search: _search,
            query: _query,
            projectOpen: _projectOpen,
            onQuery: (q) => setState(() => _query = q.toLowerCase()),
            onToggleProject: () => setState(() => _projectOpen = !_projectOpen),
            onNewChat: _newChat,
            onSettings: () => context.push('/settings'),
          ),
          Expanded(child: _CenterStage(rightOpen: _rightOpen, onToggleRight: () {
            setState(() => _rightOpen = !_rightOpen);
          })),
          if (_rightOpen) const _RightRail(),
        ],
      ),
    );
  }
}

// ─── Left rail (web `.left-rail`) ───────────────────────────────────────────

class _LeftRail extends StatelessWidget {
  const _LeftRail({
    required this.search,
    required this.query,
    required this.projectOpen,
    required this.onQuery,
    required this.onToggleProject,
    required this.onNewChat,
    required this.onSettings,
  });

  final TextEditingController search;
  final String query;
  final bool projectOpen;
  final ValueChanged<String> onQuery;
  final VoidCallback onToggleProject;
  final VoidCallback onNewChat;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    final settings = context.watch<SettingsCubit>().state.settings;
    final folder = settings.defaultFolder;
    final projectName = folder.isEmpty
        ? 'Choose a project'
        : folder.split(RegExp(r'[/\\]')).where((s) => s.isNotEmpty).last;

    return SizedBox(
      width: UniPalette.leftW,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: context.uni.panelSoft,
          border: Border(right: BorderSide(color: context.uni.border)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Brand row
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 12, 8, 8),
              child: Row(
                children: [
                  Container(
                    width: 28,
                    height: 28,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: context.uni.accent,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      'U',
                      style: GoogleFonts.outfit(
                        fontWeight: FontWeight.w800,
                        fontSize: 14,
                        color: context.uni.text,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    'UNICHAT',
                    style: GoogleFonts.outfit(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.06,
                      color: context.uni.text,
                    ),
                  ),
                  const Spacer(),
                  BlocBuilder<ThemeCubit, ThemeState>(
                    builder: (context, themeState) {
                      final isLight = themeState.mode == ThemeMode.light ||
                          (themeState.mode == ThemeMode.system &&
                              MediaQuery.platformBrightnessOf(context) ==
                                  Brightness.light);
                      return IconButton(
                        tooltip: isLight ? 'Switch to dark' : 'Switch to light',
                        onPressed: () => context.read<ThemeCubit>().toggle(),
                        icon: Icon(
                          isLight
                              ? Icons.dark_mode_outlined
                              : Icons.light_mode_outlined,
                          size: 18,
                        ),
                        visualDensity: VisualDensity.compact,
                      );
                    },
                  ),
                  IconButton(
                    tooltip: 'Settings',
                    onPressed: onSettings,
                    icon: const Icon(Icons.settings_outlined, size: 18),
                    visualDensity: VisualDensity.compact,
                  ),
                ],
              ),
            ),

            // Project switcher
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Material(
                color: context.uni.panel,
                borderRadius: BorderRadius.circular(UniPalette.radius),
                child: InkWell(
                  onTap: onToggleProject,
                  borderRadius: BorderRadius.circular(UniPalette.radius),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 10,
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 28,
                          height: 28,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: context.uni.accent.withValues(alpha: 0.25),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            projectName.isNotEmpty
                                ? projectName[0].toUpperCase()
                                : 'S',
                            style: GoogleFonts.outfit(
                              fontWeight: FontWeight.w700,
                              fontSize: 13,
                              color: context.uni.accent,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                projectName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: GoogleFonts.outfit(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: context.uni.text,
                                ),
                              ),
                              Text(
                                folder.isEmpty
                                    ? 'Click to set folder'
                                    : 'Protected · click to change',
                                style: GoogleFonts.outfit(
                                  fontSize: 11,
                                  color: context.uni.muted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Icon(
                          projectOpen
                              ? Icons.expand_less
                              : Icons.expand_more,
                          size: 16,
                          color: context.uni.muted,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            if (projectOpen)
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
                child: Text(
                  folder.isEmpty ? 'Set default folder in Settings → General' : folder,
                  style: GoogleFonts.outfit(
                    fontSize: 11,
                    color: context.uni.muted,
                  ),
                ),
              ),

            // Connection chip
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
              child: BlocBuilder<ConnectionCubit, ServerConnectionState>(
                builder: (context, conn) {
                  final color = conn.connected
                      ? context.uni.success
                      : conn.connecting || conn.startingServer
                          ? context.uni.accent
                          : context.uni.danger;
                  final label = conn.connected
                      ? (conn.serverManaged
                          ? 'Local server · ready'
                          : 'Connected')
                      : conn.startingServer
                          ? 'Starting server…'
                          : conn.connecting
                              ? 'Connecting…'
                              : (conn.error != null ? 'Server error' : 'Offline');
                  return Tooltip(
                    message: conn.error ?? conn.statusMessage ?? conn.baseUrl,
                    child: Row(
                      children: [
                        Icon(Icons.circle, size: 8, color: color),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            label,
                            style: GoogleFonts.outfit(
                              fontSize: 11,
                              color: context.uni.mutedStrong,
                            ),
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),

            // Chats head
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 16, 8, 6),
              child: Row(
                children: [
                  Text(
                    'CHATS',
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.08,
                      color: context.uni.muted,
                    ),
                  ),
                  const Spacer(),
                  IconButton(
                    tooltip: 'New chat',
                    onPressed: onNewChat,
                    icon: const Icon(Icons.add, size: 18),
                    visualDensity: VisualDensity.compact,
                  ),
                ],
              ),
            ),

            // Search
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: TextField(
                controller: search,
                onChanged: onQuery,
                style: GoogleFonts.outfit(fontSize: 13, color: context.uni.text),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: 'Search chats',
                  prefixIcon: const Icon(Icons.search, size: 16),
                  prefixIconConstraints:
                      const BoxConstraints(minWidth: 32, minHeight: 32),
                  contentPadding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                  filled: true,
                  fillColor: context.uni.inputBg,
                ),
              ),
            ),
            const SizedBox(height: 8),

            // Session list
            Expanded(
              child: BlocBuilder<ConversationsCubit, ConversationsState>(
                builder: (context, state) {
                  if (state.loading && state.items.isEmpty) {
                    return const Center(
                      child: CircularProgressIndicator(strokeWidth: 2),
                    );
                  }
                  final items = state.items.where((c) {
                    if (query.isEmpty) return true;
                    return c.title.toLowerCase().contains(query) ||
                        c.folder.toLowerCase().contains(query);
                  }).toList();
                  if (items.isEmpty) {
                    return Padding(
                      padding: const EdgeInsets.all(16),
                      child: Text(
                        'No conversations yet',
                        style: GoogleFonts.outfit(
                          fontSize: 12,
                          color: context.uni.muted,
                        ),
                        textAlign: TextAlign.center,
                      ),
                    );
                  }
                  return ListView.separated(
                    padding: const EdgeInsets.fromLTRB(8, 0, 8, 12),
                    itemCount: items.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 2),
                    itemBuilder: (context, i) {
                      final c = items[i];
                      return ConversationTile(
                        conversation: c,
                        selected: c.id == state.selectedId,
                        onTap: () async {
                          context.read<ConversationsCubit>().select(c.id);
                          await context.read<ChatCubit>().openConversation(c);
                        },
                      );
                    },
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ─── Center stage ───────────────────────────────────────────────────────────

class _CenterStage extends StatelessWidget {
  const _CenterStage({
    required this.rightOpen,
    required this.onToggleRight,
  });

  final bool rightOpen;
  final VoidCallback onToggleRight;

  @override
  Widget build(BuildContext context) {
    final selected = context.watch<ConversationsCubit>().state.selected;
    final settings = context.watch<SettingsCubit>().state.settings;
    final project = settings.defaultFolder.isEmpty
        ? 'No project'
        : settings.defaultFolder
            .split(RegExp(r'[/\\]'))
            .where((s) => s.isNotEmpty)
            .last;

    return ColoredBox(
      color: context.uni.bg,
      child: Column(
        children: [
          // Header breadcrumb
          Container(
            height: 48,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: context.uni.border)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text.rich(
                    TextSpan(
                      style: GoogleFonts.outfit(
                        fontSize: 14,
                        color: context.uni.mutedStrong,
                      ),
                      children: [
                        TextSpan(text: project),
                        const TextSpan(text: '  /  '),
                        TextSpan(
                          text: selected?.title ?? 'New conversation',
                          style: TextStyle(
                            color: context.uni.text,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                IconButton(
                  tooltip: rightOpen ? 'Hide inspector' : 'Show inspector',
                  onPressed: onToggleRight,
                  icon: Icon(
                    rightOpen
                        ? Icons.view_sidebar
                        : Icons.view_sidebar_outlined,
                    size: 18,
                  ),
                ),
                IconButton(
                  tooltip: 'Refresh',
                  onPressed: () async {
                    final convCubit = context.read<ConversationsCubit>();
                    final chatCubit = context.read<ChatCubit>();
                    await convCubit.load();
                    final c = convCubit.state.selected;
                    if (c != null) {
                      await chatCubit.openConversation(c);
                    }
                  },
                  icon: const Icon(Icons.refresh, size: 18),
                ),
              ],
            ),
          ),

          // Timeline
          Expanded(
            child: BlocBuilder<ChatCubit, ChatState>(
              builder: (context, chat) {
                if (chat.conversationId == null && chat.messages.isEmpty) {
                  return _EmptyState(
                    workflows:
                        context.watch<SettingsCubit>().state.workflows,
                    onPickRecipe: (id) {
                      context.read<ChatCubit>().setWorkflowId(id);
                    },
                    onAsk: () {
                      context.read<ChatCubit>().setMode(ConversationMode.ask);
                      context.read<ChatCubit>().setComposerText(
                            'Explain how this project is structured',
                          );
                    },
                    onPlan: () {
                      context.read<ChatCubit>().setMode(ConversationMode.plan);
                      context
                          .read<ChatCubit>()
                          .setComposerText('Make a plan for ');
                    },
                    onExecute: () {
                      context
                          .read<ChatCubit>()
                          .setMode(ConversationMode.execute);
                    },
                  );
                }
                if (chat.loading && chat.messages.isEmpty) {
                  return const Center(
                    child: CircularProgressIndicator(strokeWidth: 2),
                  );
                }
                return ListView.builder(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  itemCount: chat.messages.length,
                  itemBuilder: (context, i) =>
                      MessageBubble(message: chat.messages[i]),
                );
              },
            ),
          ),

          BlocBuilder<RunCubit, RunUiState>(
            builder: (context, runState) {
              return RunSummaryCard(
                state: runState,
                onApply: () => context.read<RunCubit>().apply(),
                onCancel: () => context.read<RunCubit>().cancel(),
              );
            },
          ),

          BlocBuilder<ChatCubit, ChatState>(
            builder: (context, chat) {
              final settingsState = context.watch<SettingsCubit>().state;
              final runState = context.watch<RunCubit>().state;
              final chatCubit = context.read<ChatCubit>();
              return ComposerBar(
                text: chat.composerText,
                mode: chat.mode,
                workflows: settingsState.workflows,
                workflowId: chat.workflowId,
                castLabels: chatCubit.castStripLabels,
                safety: chatCubit.safetyLabel(runState),
                sending: chat.sending,
                onTextChanged: chatCubit.setComposerText,
                onModeChanged: chatCubit.setMode,
                onWorkflowChanged: chatCubit.setWorkflowId,
                onSend: chatCubit.send,
              );
            },
          ),
        ],
      ),
    );
  }
}

// ─── Right rail ─────────────────────────────────────────────────────────────

class _RightRail extends StatelessWidget {
  const _RightRail();

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: UniPalette.rightW,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: context.uni.panelSoft,
          border: Border(left: BorderSide(color: context.uni.border)),
        ),
        child: BlocBuilder<RunCubit, RunUiState>(
          builder: (context, runState) {
            return Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'CHANGES',
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.08,
                      color: context.uni.muted,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    runState.changeCount == 0
                        ? 'No patch yet — run Execute or a team recipe'
                        : '${runState.changeCount} file(s) in patch bundle',
                    style: GoogleFonts.outfit(
                      fontSize: 13,
                      color: context.uni.textSoft,
                    ),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    'STATUS',
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.08,
                      color: context.uni.muted,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    runState.stageLabel ?? 'Ready',
                    style: GoogleFonts.outfit(
                      fontSize: 13,
                      color: context.uni.textSoft,
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

// ─── Empty state (web timeline-empty) ───────────────────────────────────────

class _EmptyState extends StatelessWidget {
  const _EmptyState({
    required this.workflows,
    required this.onPickRecipe,
    required this.onAsk,
    required this.onPlan,
    required this.onExecute,
  });

  final List<WorkflowEntity> workflows;
  final ValueChanged<String> onPickRecipe;
  final VoidCallback onAsk;
  final VoidCallback onPlan;
  final VoidCallback onExecute;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 480),
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 48,
                height: 48,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: context.uni.panel,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: context.uni.border),
                ),
                child: const Text('✦', style: TextStyle(fontSize: 22)),
              ),
              const SizedBox(height: 18),
              Text(
                'Start a chat',
                style: GoogleFonts.outfit(
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                  color: context.uni.text,
                ),
              ),
              const SizedBox(height: 10),
              Text(
                'Auto routes for you. Or cast a team: Settings → Personas → Team recipes, then pick a recipe in the composer. Work stays isolated until Apply.',
                textAlign: TextAlign.center,
                style: GoogleFonts.outfit(
                  fontSize: 14,
                  height: 1.45,
                  color: context.uni.mutedStrong,
                ),
              ),
              const SizedBox(height: 22),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                alignment: WrapAlignment.center,
                children: [
                  _SuggestionChip(
                    label: 'Explain codebase',
                    onTap: onAsk,
                  ),
                  _SuggestionChip(
                    label: 'Create a plan',
                    onTap: onPlan,
                  ),
                  _SuggestionChip(
                    label: 'Execute next ticket',
                    onTap: onExecute,
                  ),
                  if (workflows.isNotEmpty)
                    _SuggestionChip(
                      label: 'Team recipe: ${workflows.first.name}',
                      onTap: () => onPickRecipe(workflows.first.id),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SuggestionChip extends StatelessWidget {
  const _SuggestionChip({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: context.uni.panel,
      borderRadius: BorderRadius.circular(UniPalette.radiusLg),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(UniPalette.radiusLg),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          constraints: const BoxConstraints(minWidth: 140),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(UniPalette.radiusLg),
            border: Border.all(color: context.uni.border),
          ),
          child: Text(
            label,
            style: GoogleFonts.outfit(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: context.uni.textSoft,
            ),
          ),
        ),
      ),
    );
  }
}
