import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/entities/plan.dart';
import '../../domain/entities/round_table.dart';
import '../bloc/chat/chat_cubit.dart';
import '../bloc/conversations/conversations_cubit.dart';
import '../bloc/git/git_cubit.dart';
import '../bloc/round_table/round_table_cubit.dart';
import '../bloc/settings/settings_cubit.dart';
import '../bloc/tickets/tickets_cubit.dart';
import '../widgets/uni_logo.dart';

/// Ordered model-pair consensus relay with certified executor-ticket output.
class RoundTablePage extends StatefulWidget {
  const RoundTablePage({super.key});

  @override
  State<RoundTablePage> createState() => _RoundTablePageState();
}

class _RoundTablePageState extends State<RoundTablePage> {
  final _prompt = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final folder = context.read<SettingsCubit>().state.settings.defaultFolder;
      await context.read<RoundTableCubit>().loadSetup(defaultFolder: folder);
      if (!mounted) return;
      final p = context.read<RoundTableCubit>().state.prompt;
      if (p.isNotEmpty) _prompt.text = p;
    });
  }

  @override
  void dispose() {
    _prompt.dispose();
    super.dispose();
  }

  Future<void> _browseFolder() async {
    await context.read<SettingsCubit>().browseProjectFolder();
    if (!mounted) return;
    final folder = context.read<SettingsCubit>().state.settings.defaultFolder;
    if (folder.isNotEmpty) {
      context.read<RoundTableCubit>().setFolder(folder);
    }
  }

  Future<void> _openExportedChat(String conversationId) async {
    await context.read<ConversationsCubit>().load();
    if (!mounted) return;
    context.read<ConversationsCubit>().select(conversationId);
    final items = context.read<ConversationsCubit>().state.items;
    ConversationEntity? conv;
    for (final c in items) {
      if (c.id == conversationId) {
        conv = c;
        break;
      }
    }
    if (conv != null) {
      await context.read<ChatCubit>().openConversation(conv);
      if (!mounted) return;
      await context.read<TicketsCubit>().load(conv);
      if (!mounted) return;
      final folder = conv.folder.isNotEmpty
          ? conv.folder
          : context.read<SettingsCubit>().state.settings.defaultFolder;
      if (folder.isNotEmpty) {
        await context.read<GitCubit>().load(folder);
      }
    }
    if (!mounted) return;
    context.go('/');
  }

  Future<void> _exportExisting() async {
    final cubit = context.read<RoundTableCubit>();
    final roomFolder = cubit.state.folder.trim();
    final convs = context
        .read<ConversationsCubit>()
        .state
        .items
        .where((c) {
          if (roomFolder.isEmpty) return true;
          return c.folder.isEmpty || _samePath(c.folder, roomFolder);
        })
        .where((c) {
          final status = c.plan?.approvalStatus;
          // Only draft or empty boards
          if (c.plan == null || c.plan!.tickets.isEmpty) return true;
          return status == PlanApprovalStatus.draft;
        })
        .toList();

    if (convs.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('No same-project draft chats available — use New chat'),
        ),
      );
      return;
    }

    final chosen = await showDialog<ConversationEntity>(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          backgroundColor: context.uni.panel,
          title: Text(
            'Replace draft board',
            style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
          ),
          content: SizedBox(
            width: 440,
            height: 380,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'This replaces the draft ticket board. It does not merge tickets.',
                  style: GoogleFonts.outfit(
                    fontSize: 12,
                    color: context.uni.muted,
                  ),
                ),
                const SizedBox(height: 10),
                Expanded(
                  child: ListView.builder(
                    itemCount: convs.length,
                    itemBuilder: (_, i) {
                      final c = convs[i];
                      final n = c.plan?.tickets.length ?? 0;
                      return ListTile(
                        title: Text(
                          c.title,
                          style: GoogleFonts.outfit(fontSize: 14),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: Text(
                          '${c.folder.isEmpty ? "no folder" : c.folder} · $n ticket(s) · ${c.plan == null ? "empty" : c.plan!.approvalStatus.name}',
                          style: GoogleFonts.outfit(
                            fontSize: 11,
                            color: context.uni.muted,
                          ),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                        onTap: () => Navigator.pop(ctx, c),
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
          ],
        );
      },
    );
    if (chosen == null || !mounted) return;

    final incoming = cubit.state.room?.plan?.tickets.length ?? 0;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: context.uni.panel,
        title: Text(
          'Confirm replace',
          style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
        ),
        content: Text(
          'Replace draft board on “${chosen.title}” '
          '(${chosen.plan?.tickets.length ?? 0} tickets) with $incoming '
          'round-table tickets?\n\nThis does not merge — the old draft board is discarded.',
          style: GoogleFonts.outfit(fontSize: 13, height: 1.4),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Replace board'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;

    final cid = await cubit.exportToChat(conversationId: chosen.id);
    if (!mounted || cid == null) return;
    await _openExportedChat(cid);
  }

  Future<void> _exportNew() async {
    final cid = await context.read<RoundTableCubit>().exportToChat();
    if (!mounted || cid == null) return;
    await _openExportedChat(cid);
  }

  bool _samePath(String a, String b) {
    final na = a.replaceAll('\\', '/').replaceAll(RegExp(r'/+$'), '');
    final nb = b.replaceAll('\\', '/').replaceAll(RegExp(r'/+$'), '');
    return na == nb;
  }

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return Scaffold(
      backgroundColor: uni.bg,
      body: Column(
        children: [
          _Header(onBack: () => context.go('/')),
          Expanded(
            child: BlocBuilder<RoundTableCubit, RoundTableUiState>(
              builder: (context, state) {
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      flex: 5,
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(28, 16, 16, 24),
                        children: [
                          Text(
                            'Turn one requirement into agreed, executable tickets',
                            style: GoogleFonts.outfit(
                              fontSize: 22,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Each model pair debates one proposal, hands it forward, and later ratifies the exact final plan. Tickets are created only after every pair is green.',
                            style: GoogleFonts.outfit(
                              fontSize: 13,
                              color: uni.muted,
                            ),
                          ),
                          const SizedBox(height: 18),
                          _StepLabel(
                            number: 1,
                            title: 'Requirement',
                            detail: 'Describe the outcome once; every group receives the same authoritative request.',
                          ),
                          const SizedBox(height: 8),
                          TextField(
                            controller: _prompt,
                            enabled: !state.running,
                            onChanged: context
                                .read<RoundTableCubit>()
                                .setPrompt,
                            minLines: 4,
                            maxLines: 9,
                            decoration: InputDecoration(
                              labelText: 'What do you need built or changed?',
                              hintText:
                                  'State the problem, desired behavior, constraints, and success criteria…',
                              filled: true,
                              fillColor: uni.panel,
                            ),
                            style: GoogleFonts.outfit(fontSize: 14),
                          ),
                          const SizedBox(height: 18),
                          _StepLabel(
                            number: 2,
                            title: 'Project evidence',
                            detail: 'Models research this captured snapshot; the final tickets cite exact files and lines.',
                          ),
                          const SizedBox(height: 8),
                          _ProjectField(
                            folder: state.folder,
                            onBrowse: state.running ? null : _browseFolder,
                            onChanged: state.running
                                ? null
                                : context.read<RoundTableCubit>().setFolder,
                            recent: context
                                .watch<SettingsCubit>()
                                .state
                                .recentProjects,
                            onPickRecent: state.running
                                ? null
                                : (p) {
                                    context.read<RoundTableCubit>().setFolder(p);
                                    context
                                        .read<SettingsCubit>()
                                        .applyProjectFolder(p);
                                  },
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Text(
                                'Snapshot',
                                style: GoogleFonts.outfit(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                  color: uni.mutedStrong,
                                ),
                              ),
                              const SizedBox(width: 12),
                              ChoiceChip(
                                label: const Text('Local workspace'),
                                selected: state.baselineMode == 'include_local',
                                onSelected: state.running
                                    ? null
                                    : (_) => context
                                          .read<RoundTableCubit>()
                                          .setBaselineMode('include_local'),
                              ),
                              const SizedBox(width: 8),
                              ChoiceChip(
                                label: const Text('Git HEAD only'),
                                selected: state.baselineMode == 'from_head',
                                onSelected: state.running
                                    ? null
                                    : (_) => context
                                          .read<RoundTableCubit>()
                                          .setBaselineMode('from_head'),
                              ),
                            ],
                          ),
                          const SizedBox(height: 16),
                          _StepLabel(
                            number: 3,
                            title: 'Set the table',
                            detail: 'Add 1–6 ordered pairs. Each pair keeps two sticky sessions and must agree before handoff.',
                          ),
                          const SizedBox(height: 8),
                          if (state.setupWarnings.isNotEmpty)
                            ...state.setupWarnings.map(
                              (w) => Padding(
                                padding: const EdgeInsets.only(bottom: 6),
                                child: Text(
                                  '⚠ $w',
                                  style: GoogleFonts.outfit(
                                    fontSize: 12,
                                    color: uni.danger,
                                  ),
                                ),
                              ),
                            ),
                          if (state.reusedAgentIds.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: Text(
                                'A model is seated more than once. Every seat still receives its own sticky session.',
                                style: GoogleFonts.outfit(
                                  fontSize: 12,
                                  color: uni.mutedStrong,
                                ),
                              ),
                            ),
                          ...List.generate(state.groups.length, (gi) {
                            return _GroupSetupCard(
                              index: gi,
                              group: state.groups[gi],
                              agents: state.agents,
                              enabled: !state.running,
                              onName: (n) => context
                                  .read<RoundTableCubit>()
                                  .updateGroupName(gi, n),
                              onSeat: (si, seat) => context
                                  .read<RoundTableCubit>()
                                  .updateSeat(gi, si, seat),
                              canRemove:
                                  state.groups.length > state.minGroups,
                              onRemove: () => context
                                  .read<RoundTableCubit>()
                                  .removeGroup(gi),
                              onMoveUp: gi > 0
                                  ? () => context
                                      .read<RoundTableCubit>()
                                      .moveGroup(gi, -1)
                                  : null,
                              onMoveDown: gi < state.groups.length - 1
                                  ? () => context
                                      .read<RoundTableCubit>()
                                      .moveGroup(gi, 1)
                                  : null,
                            );
                          }),
                          if (!state.running &&
                              state.groups.length < state.maxGroups)
                            Align(
                              alignment: Alignment.centerLeft,
                              child: OutlinedButton.icon(
                                onPressed: () => context
                                    .read<RoundTableCubit>()
                                    .addGroup(),
                                icon: const Icon(Icons.add_rounded),
                                label: const Text('Add another model pair'),
                              ),
                            ),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              FilledButton.icon(
                                onPressed: state.canStart
                                    ? () => context
                                          .read<RoundTableCubit>()
                                          .start()
                                    : null,
                                icon: state.running
                                    ? const SizedBox(
                                        width: 14,
                                        height: 14,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                        ),
                                      )
                                    : const Icon(Icons.play_arrow_rounded),
                                label: Text(
                                  state.running
                                      ? 'In session…'
                                      : 'Start consensus relay',
                                ),
                              ),
                              const SizedBox(width: 10),
                              if (state.room != null && !state.running)
                                TextButton(
                                  onPressed: () => context
                                      .read<RoundTableCubit>()
                                      .resetRun(),
                                  child: const Text('Reset session'),
                                ),
                              if (state.room?.state ==
                                      RoundTableState.settled ||
                                  state.room?.state ==
                                      RoundTableState.exported) ...[
                                const SizedBox(width: 8),
                                OutlinedButton.icon(
                                  onPressed: _exportNew,
                                  icon: const Icon(Icons.add_comment_outlined),
                                  label: const Text('New chat'),
                                ),
                                const SizedBox(width: 8),
                                OutlinedButton.icon(
                                  onPressed: _exportExisting,
                                  icon: const Icon(Icons.swap_horiz),
                                  label: const Text('Replace draft board'),
                                ),
                              ],
                            ],
                          ),
                          if (state.error != null) ...[
                            const SizedBox(height: 10),
                            Text(
                              state.error!,
                              style: GoogleFonts.outfit(
                                fontSize: 12,
                                color: uni.danger,
                              ),
                            ),
                          ],
                          const SizedBox(height: 20),
                          SizedBox(
                            child: _ConsensusRelay(
                              room: state.room,
                              drafts: state.groups,
                            ),
                          ),
                        ],
                      ),
                    ),
                    SizedBox(
                      width: 390,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          color: uni.panel,
                          border: Border(left: BorderSide(color: uni.border)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Padding(
                              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                              child: Text(
                                'Live feed',
                                style: GoogleFonts.outfit(
                                  fontWeight: FontWeight.w700,
                                  fontSize: 14,
                                ),
                              ),
                            ),
                            Expanded(
                              flex: state.room?.plan?.tickets.isNotEmpty == true
                                  ? 2
                                  : 1,
                              child: state.events.isEmpty
                                  ? Center(
                                      child: Padding(
                                        padding: const EdgeInsets.all(24),
                                        child: Text(
                                          'Enter one requirement, arrange the model pairs, then start.\nDialogue, handoffs, ratification, and ticket gates appear here.',
                                          textAlign: TextAlign.center,
                                          style: GoogleFonts.outfit(
                                            fontSize: 12,
                                            color: uni.muted,
                                            height: 1.4,
                                          ),
                                        ),
                                      ),
                                    )
                                  : ListView.builder(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 12,
                                      ),
                                      itemCount: state.events.length,
                                      itemBuilder: (_, i) =>
                                          _EventTile(event: state.events[i]),
                                    ),
                            ),
                            if (state.room?.proposal != null ||
                                state.room?.plan?.tickets.isNotEmpty == true) ...[
                              const Divider(height: 1),
                              Expanded(
                                flex: 3,
                                child: ListView(
                                  padding: const EdgeInsets.all(14),
                                  children: [
                                    if (state.room?.proposal != null) ...[
                                      Row(
                                        children: [
                                          const Icon(
                                            Icons.hub_outlined,
                                            size: 16,
                                          ),
                                          const SizedBox(width: 6),
                                          Expanded(
                                            child: Text(
                                              'Canonical proposal · v${state.room!.proposal!.version}',
                                              style: GoogleFonts.outfit(
                                                fontWeight: FontWeight.w700,
                                                fontSize: 13,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 6),
                                      Text(
                                        state.room!.proposal!.summary,
                                        style: GoogleFonts.outfit(
                                          fontSize: 11.5,
                                          color: uni.textSoft,
                                          height: 1.35,
                                        ),
                                      ),
                                      const SizedBox(height: 12),
                                    ],
                                    if (state.room?.plan?.tickets.isNotEmpty ==
                                        true) ...[
                                      Row(
                                        children: [
                                          Icon(
                                            state.room!.ticketReadiness?.ok ==
                                                    true
                                                ? Icons.verified_rounded
                                                : Icons.pending_actions,
                                            size: 16,
                                            color: state.room!.ticketReadiness
                                                        ?.ok ==
                                                    true
                                                ? const Color(0xFF22C55E)
                                                : uni.muted,
                                          ),
                                          const SizedBox(width: 6),
                                          Expanded(
                                            child: Text(
                                              'Executor tickets (${state.room!.plan!.tickets.length})',
                                              style: GoogleFonts.outfit(
                                                fontWeight: FontWeight.w700,
                                                fontSize: 13,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 8),
                                      ...state.room!.plan!.tickets.map(
                                        (ticket) => _ExecutorTicketCard(
                                          ticket: ticket,
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _ProjectField extends StatelessWidget {
  const _ProjectField({
    required this.folder,
    required this.onBrowse,
    required this.onChanged,
    required this.recent,
    required this.onPickRecent,
  });

  final String folder;
  final VoidCallback? onBrowse;
  final ValueChanged<String>? onChanged;
  final List<String> recent;
  final ValueChanged<String>? onPickRecent;

  @override
  Widget build(BuildContext context) {
    final name = folder.isEmpty
        ? 'Choose a project'
        : folder.split(RegExp(r'[/\\]')).where((s) => s.isNotEmpty).last;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: InputDecorator(
                decoration: InputDecoration(
                  labelText: 'Project',
                  filled: true,
                  fillColor: context.uni.panel,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name,
                      style: GoogleFonts.outfit(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (folder.isNotEmpty)
                      Text(
                        folder,
                        style: GoogleFonts.outfit(
                          fontSize: 11,
                          color: context.uni.muted,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton(onPressed: onBrowse, child: const Text('Browse…')),
          ],
        ),
        if (onChanged != null) ...[
          const SizedBox(height: 6),
          TextFormField(
            initialValue: folder,
            onChanged: onChanged,
            decoration: const InputDecoration(
              labelText: 'Or paste absolute path',
              isDense: true,
            ),
            style: GoogleFonts.outfit(fontSize: 12),
          ),
        ],
        if (recent.isNotEmpty && onPickRecent != null) ...[
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 4,
            children: recent.take(4).map((p) {
              final short = p
                  .split(RegExp(r'[/\\]'))
                  .where((s) => s.isNotEmpty)
                  .last;
              return ActionChip(
                label: Text(short, style: GoogleFonts.outfit(fontSize: 11)),
                onPressed: () => onPickRecent!(p),
              );
            }).toList(),
          ),
        ],
      ],
    );
  }
}

class _GroupSetupCard extends StatelessWidget {
  const _GroupSetupCard({
    required this.index,
    required this.group,
    required this.agents,
    required this.enabled,
    required this.onName,
    required this.onSeat,
    required this.canRemove,
    required this.onRemove,
    this.onMoveUp,
    this.onMoveDown,
  });

  final int index;
  final GroupDraft group;
  final List<SetupAgentOption> agents;
  final bool enabled;
  final ValueChanged<String> onName;
  final void Function(int seatIndex, SeatDraft seat) onSeat;
  final bool canRemove;
  final VoidCallback onRemove;
  final VoidCallback? onMoveUp;
  final VoidCallback? onMoveDown;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      color: uni.panel,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 28,
                  height: 28,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: uni.accent.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    '${index + 1}',
                    style: GoogleFonts.outfit(
                      fontWeight: FontWeight.w800,
                      color: uni.accent,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextFormField(
                    key: ValueKey('round-table-group-$index-${group.name}'),
                    initialValue: group.name,
                    enabled: enabled,
                    onChanged: onName,
                    decoration: const InputDecoration(
                      labelText: 'Pair name',
                      isDense: true,
                    ),
                    style: GoogleFonts.outfit(
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: enabled ? onMoveUp : null,
                  tooltip: 'Move earlier',
                  icon: const Icon(Icons.arrow_upward_rounded, size: 18),
                ),
                IconButton(
                  onPressed: enabled ? onMoveDown : null,
                  tooltip: 'Move later',
                  icon: const Icon(Icons.arrow_downward_rounded, size: 18),
                ),
                IconButton(
                  onPressed: enabled && canRemove ? onRemove : null,
                  tooltip: 'Remove pair',
                  icon: const Icon(Icons.close_rounded, size: 18),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(left: 36, top: 5),
              child: Text(
                index == 0
                    ? 'Builds the first evidence-backed proposal.'
                    : 'Receives the agreed proposal from the previous pair and may revise it.',
                style: GoogleFonts.outfit(fontSize: 11, color: uni.muted),
              ),
            ),
            const SizedBox(height: 10),
            ...List.generate(group.seats.length, (si) {
              final seat = group.seats[si];
              final eligibleAgents = agents
                  .where(
                    (agent) => agent.rolesAllowed.contains(seat.role),
                  )
                  .toList();
              final agentIds = eligibleAgents.map((a) => a.id).toList();
              final agentValue = agentIds.contains(seat.agentId)
                  ? seat.agentId
                  : null;
              SetupAgentOption? selectedAgent;
              for (final agent in agents) {
                if (agent.id == seat.agentId) selectedAgent = agent;
              }
              final modelIds =
                  selectedAgent?.models.map((model) => model.id).toList() ??
                      const <String>[];
              final modelValue = modelIds.contains(seat.model)
                  ? seat.model
                  : null;
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Container(
                      width: 116,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 10,
                      ),
                      decoration: BoxDecoration(
                        color: uni.panelSoft,
                        borderRadius: BorderRadius.circular(9),
                        border: Border.all(color: uni.border),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            seat.role == 'critic'
                                ? Icons.fact_check_outlined
                                : Icons.lightbulb_outline_rounded,
                            size: 15,
                            color: uni.mutedStrong,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              seat.role == 'critic'
                                  ? 'Review partner'
                                  : 'Lead model',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.outfit(
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    SizedBox(
                      width: 210,
                      child: DropdownButtonFormField<String>(
                        isExpanded: true,
                        initialValue: agentValue,
                        decoration: const InputDecoration(
                          labelText: 'Agent',
                          isDense: true,
                        ),
                        items: eligibleAgents
                            .map(
                              (agent) => DropdownMenuItem(
                                value: agent.id,
                                child: Text(
                                  agent.name,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                            )
                            .toList(),
                        onChanged: enabled
                            ? (v) {
                                if (v != null) {
                                  final agent = agents.firstWhere(
                                    (candidate) => candidate.id == v,
                                  );
                                  final model = agent.defaultModel ??
                                      (agent.models.isNotEmpty
                                          ? agent.models.first.id
                                          : '');
                                  onSeat(
                                    si,
                                    seat.copyWith(
                                      agentId: v,
                                      model: model,
                                      reasoning: agent.defaultReasoning ?? '',
                                      label: agent.name,
                                    ),
                                  );
                                }
                              }
                            : null,
                      ),
                    ),
                    if (selectedAgent?.models.isNotEmpty == true)
                      SizedBox(
                        width: 230,
                        child: DropdownButtonFormField<String>(
                          isExpanded: true,
                          initialValue: modelValue,
                          decoration: const InputDecoration(
                            labelText: 'Model',
                            isDense: true,
                          ),
                          items: selectedAgent!.models
                              .map(
                                (model) => DropdownMenuItem(
                                  value: model.id,
                                  child: Text(
                                    model.name,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                              )
                              .toList(),
                          onChanged: enabled
                              ? (value) {
                                  if (value != null) {
                                    onSeat(si, seat.copyWith(model: value));
                                  }
                                }
                              : null,
                        ),
                      ),
                  ],
                ),
              );
            }),
          ],
        ),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.onBack});

  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 52,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        color: context.uni.panel,
        border: Border(bottom: BorderSide(color: context.uni.border)),
      ),
      child: Row(
        children: [
          IconButton(
            onPressed: onBack,
            icon: const Icon(Icons.arrow_back_rounded, size: 20),
            tooltip: 'Back to chats',
          ),
          const UniLogo(size: 22),
          const SizedBox(width: 8),
          Text(
            'Round table',
            style: GoogleFonts.outfit(
              fontWeight: FontWeight.w600,
              fontSize: 14,
            ),
          ),
          const Spacer(),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: context.uni.panelSoft,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: context.uni.border),
            ),
            child: Text(
              'Consensus relay · certified tickets',
              style: GoogleFonts.outfit(fontSize: 11, color: context.uni.muted),
            ),
          ),
        ],
      ),
    );
  }
}

class _StepLabel extends StatelessWidget {
  const _StepLabel({
    required this.number,
    required this.title,
    required this.detail,
  });

  final int number;
  final String title;
  final String detail;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 24,
          height: 24,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: uni.accent,
            shape: BoxShape.circle,
          ),
          child: Text(
            '$number',
            style: GoogleFonts.outfit(
              color: Colors.white,
              fontSize: 11,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
        const SizedBox(width: 9),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: GoogleFonts.outfit(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Text(
                detail,
                style: GoogleFonts.outfit(
                  fontSize: 11.5,
                  color: uni.muted,
                  height: 1.3,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _ConsensusRelay extends StatelessWidget {
  const _ConsensusRelay({required this.room, required this.drafts});

  final RoundTableRoom? room;
  final List<GroupDraft> drafts;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: uni.panelSoft,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: uni.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.route_outlined, size: 18),
                const SizedBox(width: 7),
                Text(
                  'Consensus relay',
                  style: GoogleFonts.outfit(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                  ),
                ),
                const Spacer(),
                Text(
                  room == null ? 'Ready to configure' : _phaseLabel(room!.phase),
                  style: GoogleFonts.outfit(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: room?.state == RoundTableState.settled ||
                            room?.state == RoundTableState.exported
                        ? const Color(0xFF22C55E)
                        : uni.mutedStrong,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (room == null)
              ...List.generate(drafts.length, (index) {
                final group = drafts[index];
                return _DraftRelayGroup(
                  group: group,
                  index: index,
                  isLast: index == drafts.length - 1,
                );
              })
            else
              ...List.generate(room!.groups.length, (index) {
                final group = room!.groups[index];
                return _LiveRelayGroup(
                  group: group,
                  index: index,
                  isLast: index == room!.groups.length - 1,
                );
              }),
            if (room?.ticketReadiness?.ok == true) ...[
              const SizedBox(height: 4),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFF22C55E).withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: const Color(0xFF22C55E).withValues(alpha: 0.35),
                  ),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.verified_rounded,
                      size: 18,
                      color: Color(0xFF22C55E),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Unanimous proposal · exact file/line checks passed · ${room!.ticketReadiness!.auditedByGroupIds.length} group audit(s)',
                        style: GoogleFonts.outfit(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  static String _phaseLabel(String phase) {
    switch (phase) {
      case 'deliberation':
        return 'Pairs deliberating';
      case 'ratification':
        return 'All-seat ratification';
      case 'ticketing':
        return 'Compiling tickets';
      case 'settled':
        return 'Unanimous · certified';
      case 'failed':
        return 'Needs attention';
      default:
        return 'Ready';
    }
  }
}

class _DraftRelayGroup extends StatelessWidget {
  const _DraftRelayGroup({
    required this.group,
    required this.index,
    required this.isLast,
  });

  final GroupDraft group;
  final int index;
  final bool isLast;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return Column(
      children: [
        Container(
          padding: const EdgeInsets.all(11),
          decoration: BoxDecoration(
            color: uni.panel,
            borderRadius: BorderRadius.circular(11),
            border: Border.all(color: uni.border),
          ),
          child: Row(
            children: [
              Text(
                '${index + 1}',
                style: GoogleFonts.outfit(
                  fontWeight: FontWeight.w800,
                  color: uni.accent,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  group.name,
                  style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
                ),
              ),
              ...group.seats.map(
                (seat) => Padding(
                  padding: const EdgeInsets.only(left: 6),
                  child: Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(
                      seat.model.isNotEmpty ? seat.model : seat.agentId,
                      style: GoogleFonts.outfit(fontSize: 10),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        if (!isLast)
          Icon(Icons.arrow_downward_rounded, size: 18, color: uni.muted),
      ],
    );
  }
}

class _LiveRelayGroup extends StatelessWidget {
  const _LiveRelayGroup({
    required this.group,
    required this.index,
    required this.isLast,
  });

  final RoundTableGroup group;
  final int index;
  final bool isLast;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final color = _seatTickColor(context, group.tick);
    return Column(
      children: [
        AnimatedContainer(
          duration: const Duration(milliseconds: 240),
          padding: const EdgeInsets.all(11),
          decoration: BoxDecoration(
            color: uni.panel,
            borderRadius: BorderRadius.circular(11),
            border: Border.all(
              color: group.tick == SeatTick.speaking ? color : uni.border,
              width: group.tick == SeatTick.speaking ? 2 : 1,
            ),
          ),
          child: Column(
            children: [
              Row(
                children: [
                  Icon(_seatTickIcon(group.tick), size: 17, color: color),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${index + 1}. ${group.name}',
                      style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
                    ),
                  ),
                  if (group.rounds > 0)
                    Text(
                      '${group.rounds} dialogue round${group.rounds == 1 ? "" : "s"}',
                      style: GoogleFonts.outfit(fontSize: 10, color: uni.muted),
                    ),
                ],
              ),
              const SizedBox(height: 7),
              Row(
                children: group.seats.map((seat) {
                  final seatColor = _seatTickColor(context, seat.tick);
                  return Expanded(
                    child: Padding(
                      padding: EdgeInsets.only(
                        right: seat == group.seats.first ? 4 : 0,
                        left: seat == group.seats.first ? 0 : 4,
                      ),
                      child: Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: uni.panelSoft,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Row(
                          children: [
                            Icon(_seatTickIcon(seat.tick), size: 14, color: seatColor),
                            const SizedBox(width: 5),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    seat.modelLabel,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: GoogleFonts.outfit(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  Text(
                                    seat.role == 'critic' ? 'Review partner' : 'Lead model',
                                    style: GoogleFonts.outfit(
                                      fontSize: 9,
                                      color: uni.muted,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
              if (group.lastSummary?.isNotEmpty == true) ...[
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    group.lastSummary!,
                    style: GoogleFonts.outfit(fontSize: 10.5, color: uni.muted),
                  ),
                ),
              ],
            ],
          ),
        ),
        if (!isLast)
          Icon(Icons.arrow_downward_rounded, size: 18, color: uni.muted),
      ],
    );
  }
}

class _ExecutorTicketCard extends StatelessWidget {
  const _ExecutorTicketCard({required this.ticket});

  final RoundTableTicket ticket;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final execution = ticket.execution;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      color: uni.panelSoft,
      child: ExpansionTile(
        tilePadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
        title: Text(
          '[${ticket.id}] ${ticket.title}',
          style: GoogleFonts.outfit(fontSize: 11.5, fontWeight: FontWeight.w700),
        ),
        subtitle: Text(
          ticket.yields?.isNotEmpty == true ? ticket.yields! : ticket.description,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: GoogleFonts.outfit(fontSize: 10.5, color: uni.muted),
        ),
        children: [
          Align(
            alignment: Alignment.centerLeft,
            child: Text(
              ticket.description,
              style: GoogleFonts.outfit(fontSize: 11, height: 1.35),
            ),
          ),
          if (execution != null) ...[
            _TicketSection(title: 'Objective', lines: [execution.objective]),
            _TicketSection(
              title: 'Exact file work',
              lines: execution.fileChanges
                  .map(
                    (change) =>
                        '${change.operation.toUpperCase()} ${change.path} · ${change.location}${change.symbol?.isNotEmpty == true ? " · ${change.symbol}" : ""}\n${change.instructions.map((item) => "  • $item").join("\n")}',
                  )
                  .toList(),
            ),
            _TicketSection(
              title: 'Acceptance',
              lines: execution.acceptanceCriteria,
            ),
            _TicketSection(
              title: 'Validation',
              lines: execution.tests
                  .map((test) => '${test.command}\nExpected: ${test.expected}')
                  .toList(),
            ),
            Text(
              'Snapshot ${execution.baselineId.length > 12 ? execution.baselineId.substring(0, 12) : execution.baselineId} · research complete',
              style: GoogleFonts.outfit(fontSize: 9.5, color: uni.muted),
            ),
          ],
        ],
      ),
    );
  }
}

class _TicketSection extends StatelessWidget {
  const _TicketSection({required this.title, required this.lines});

  final String title;
  final List<String> lines;

  @override
  Widget build(BuildContext context) {
    if (lines.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Align(
        alignment: Alignment.centerLeft,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: GoogleFonts.outfit(fontSize: 10.5, fontWeight: FontWeight.w700),
            ),
            ...lines.map(
              (line) => Padding(
                padding: const EdgeInsets.only(top: 3),
                child: Text(
                  line,
                  style: GoogleFonts.outfit(fontSize: 10.5, height: 1.3),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Color _seatTickColor(BuildContext context, SeatTick tick) {
  switch (tick) {
    case SeatTick.green:
      return const Color(0xFF22C55E);
    case SeatTick.red:
      return const Color(0xFFEF4444);
    case SeatTick.speaking:
      return context.uni.accent;
    case SeatTick.pending:
      return context.uni.muted;
  }
}

IconData _seatTickIcon(SeatTick tick) {
  switch (tick) {
    case SeatTick.green:
      return Icons.check_circle_rounded;
    case SeatTick.red:
      return Icons.cancel_rounded;
    case SeatTick.speaking:
      return Icons.forum_rounded;
    case SeatTick.pending:
      return Icons.radio_button_unchecked;
  }
}

class _EventTile extends StatelessWidget {
  const _EventTile({required this.event});

  final RoundTableEvent event;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final title = event.name ?? event.phase ?? event.type;
    final body = event.text ?? event.error ?? '';
    Color? tickColor;
    if (event.tick == SeatTick.green) tickColor = const Color(0xFF22C55E);
    if (event.tick == SeatTick.red) tickColor = const Color(0xFFEF4444);
    if (event.tick == SeatTick.speaking) tickColor = uni.accent;

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: uni.panelSoft,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: uni.border),
        ),
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (tickColor != null)
                    Icon(Icons.circle, size: 8, color: tickColor),
                  if (tickColor != null) const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      title,
                      style: GoogleFonts.outfit(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  Text(
                    event.type,
                    style: GoogleFonts.outfit(fontSize: 10, color: uni.muted),
                  ),
                ],
              ),
              if (body.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  body,
                  maxLines: 6,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.outfit(
                    fontSize: 11.5,
                    height: 1.35,
                    color: uni.textSoft,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
