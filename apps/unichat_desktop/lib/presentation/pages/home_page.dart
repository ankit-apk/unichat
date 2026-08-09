import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../domain/entities/workflow.dart';
import '../bloc/chat/chat_cubit.dart';
import '../bloc/connection/connection_cubit.dart';
import '../bloc/conversations/conversations_cubit.dart';
import '../bloc/run/run_cubit.dart';
import '../bloc/settings/settings_cubit.dart';
import '../widgets/composer_bar.dart';
import '../widgets/conversation_tile.dart';
import '../widgets/message_bubble.dart';
import '../widgets/run_summary_card.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      // Starts embedded UniChat server (if needed), then loads data.
      await context.read<ConnectionCubit>().bootstrap();
      if (!mounted) return;
      if (context.read<ConnectionCubit>().state.connected) {
        await context.read<ConversationsCubit>().load();
        if (!mounted) return;
        await context.read<SettingsCubit>().load();
      }
    });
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
        title: const Text('New chat'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: folderController,
                decoration: const InputDecoration(
                  labelText: 'Project folder',
                  hintText: '/path/to/project',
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
    final theme = Theme.of(context);

    return Scaffold(
      body: Row(
        children: [
          SizedBox(
            width: 260,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: theme.colorScheme.surface,
                border: Border(
                  right: BorderSide(color: theme.colorScheme.outline),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 14, 12, 8),
                    child: Row(
                      children: [
                        Text(
                          'UniChat',
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const Spacer(),
                        IconButton(
                          tooltip: 'Settings',
                          onPressed: () => context.push('/settings'),
                          icon: const Icon(Icons.settings_outlined, size: 20),
                        ),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: FilledButton.tonalIcon(
                      onPressed: _newChat,
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('New chat'),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: BlocBuilder<ConnectionCubit, ServerConnectionState>(
                      builder: (context, conn) {
                        final color = conn.connected
                            ? theme.colorScheme.secondary
                            : conn.connecting || conn.startingServer
                                ? theme.colorScheme.primary
                                : const Color(0xFFF87171);
                        final label = conn.connected
                            ? (conn.serverManaged
                                ? 'Local server · ready'
                                : 'Connected')
                            : conn.startingServer
                                ? 'Starting server…'
                                : conn.connecting
                                    ? 'Connecting…'
                                    : (conn.error != null
                                        ? 'Server error'
                                        : 'Offline');
                        return Tooltip(
                          message: conn.error ??
                              conn.statusMessage ??
                              conn.baseUrl,
                          child: Chip(
                            avatar: Icon(Icons.circle, size: 10, color: color),
                            label: Text(
                              label,
                              style: theme.textTheme.labelSmall,
                            ),
                            visualDensity: VisualDensity.compact,
                            side: BorderSide(
                              color: theme.colorScheme.outline.withValues(
                                alpha: 0.5,
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: 8),
                  Expanded(
                    child: BlocBuilder<ConversationsCubit, ConversationsState>(
                      builder: (context, state) {
                        if (state.loading && state.items.isEmpty) {
                          return const Center(
                            child: CircularProgressIndicator(strokeWidth: 2),
                          );
                        }
                        if (state.items.isEmpty) {
                          return Center(
                            child: Padding(
                              padding: const EdgeInsets.all(16),
                              child: Text(
                                'No conversations yet',
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: theme.colorScheme.onSurface
                                      .withValues(alpha: 0.5),
                                ),
                                textAlign: TextAlign.center,
                              ),
                            ),
                          );
                        }
                        return ListView.builder(
                          itemCount: state.items.length,
                          itemBuilder: (context, i) {
                            final c = state.items[i];
                            return ConversationTile(
                              conversation: c,
                              selected: c.id == state.selectedId,
                              onTap: () async {
                                context.read<ConversationsCubit>().select(c.id);
                                await context
                                    .read<ChatCubit>()
                                    .openConversation(c);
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
          ),
          Expanded(
            child: Column(
              children: [
                Expanded(
                  child: BlocBuilder<ChatCubit, ChatState>(
                    builder: (context, chat) {
                      if (chat.conversationId == null &&
                          chat.messages.isEmpty) {
                        return _EmptyState(
                          workflows:
                              context.watch<SettingsCubit>().state.workflows,
                          onPickRecipe: (id) {
                            context.read<ChatCubit>().setWorkflowId(id);
                          },
                        );
                      }
                      if (chat.loading && chat.messages.isEmpty) {
                        return const Center(
                          child: CircularProgressIndicator(strokeWidth: 2),
                        );
                      }
                      return ListView.builder(
                        padding: const EdgeInsets.symmetric(vertical: 12),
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
                    final settings = context.watch<SettingsCubit>().state;
                    final runState = context.watch<RunCubit>().state;
                    final chatCubit = context.read<ChatCubit>();
                    final safety = chatCubit.safetyLabel(runState);
                    return ComposerBar(
                      text: chat.composerText,
                      mode: chat.mode,
                      workflows: settings.workflows,
                      workflowId: chat.workflowId,
                      castLabels: chatCubit.castStripLabels,
                      safety: safety,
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
          ),
          SizedBox(
            width: 240,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: theme.colorScheme.surface,
                border: Border(
                  left: BorderSide(color: theme.colorScheme.outline),
                ),
              ),
              child: BlocBuilder<RunCubit, RunUiState>(
                builder: (context, runState) {
                  return Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Status', style: theme.textTheme.titleSmall),
                        const SizedBox(height: 8),
                        Text(
                          runState.stageLabel ?? 'Idle',
                          style: theme.textTheme.bodySmall,
                        ),
                        const SizedBox(height: 16),
                        Text('Changes', style: theme.textTheme.titleSmall),
                        const SizedBox(height: 8),
                        Text(
                          runState.changeCount == 0
                              ? 'No patch yet'
                              : '${runState.changeCount} file(s) in patch bundle',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurface
                                .withValues(alpha: 0.6),
                          ),
                        ),
                        const Spacer(),
                        Text(
                          'Diff inspector — TODO',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSurface
                                .withValues(alpha: 0.35),
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({
    required this.workflows,
    required this.onPickRecipe,
  });

  final List<WorkflowEntity> workflows;
  final ValueChanged<String> onPickRecipe;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.chat_bubble_outline,
              size: 40,
              color: theme.colorScheme.onSurface.withValues(alpha: 0.35),
            ),
            const SizedBox(height: 16),
            Text('Start a chat', style: theme.textTheme.titleLarge),
            const SizedBox(height: 8),
            Text(
              'Pick a conversation or create a new one. '
              'Use Auto for quiet routing, or a Team recipe for a multi-agent cast.',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurface.withValues(alpha: 0.6),
              ),
            ),
            if (workflows.isNotEmpty) ...[
              const SizedBox(height: 20),
              Text(
                'Team recipe',
                style: theme.textTheme.labelMedium?.copyWith(
                  color: theme.colorScheme.secondary,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                alignment: WrapAlignment.center,
                children: [
                  for (final w in workflows)
                    ActionChip(
                      label: Text(w.name),
                      onPressed: () => onPickRecipe(w.id),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
