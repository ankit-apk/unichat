import 'dart:async';

import 'package:collection/collection.dart';
import 'package:desktop_drop/desktop_drop.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:path/path.dart' as p;

import '../../core/theme/app_theme.dart';
import '../../domain/entities/agent_profile.dart';
import '../../domain/entities/conversation.dart';
import '../bloc/chat/chat_cubit.dart';
import '../bloc/connection/connection_cubit.dart';
import '../bloc/conversations/conversations_cubit.dart';
import '../bloc/git/git_cubit.dart';
import '../bloc/permission/permission_cubit.dart';
import '../bloc/run/run_cubit.dart';
import '../bloc/settings/settings_cubit.dart';
import '../bloc/theme/theme_cubit.dart';
import '../bloc/tickets/tickets_cubit.dart';
import '../router/app_router.dart';
import '../widgets/composer_bar.dart';
import '../widgets/conversation_tile.dart';
import '../widgets/git_status_bar.dart';
import '../widgets/live_stage_bar.dart';
import '../widgets/message_bubble.dart';
import '../widgets/permission_dialog.dart';
import '../widgets/run_summary_card.dart';
import '../widgets/uni_logo.dart';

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
  String? _permissionDialogId;
  bool _permissionDialogOpen = false;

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
        if (!mounted) return;
        final settingsCubit = context.read<SettingsCubit>();
        final gitCubit = context.read<GitCubit>();
        final ticketsCubit = context.read<TicketsCubit>();
        final conversationsCubit = context.read<ConversationsCubit>();
        final folder = settingsCubit.state.settings.defaultFolder;
        if (folder.isNotEmpty) {
          await gitCubit.load(folder);
        }
        if (!mounted) return;
        final selected = conversationsCubit.state.selected;
        if (selected != null) {
          await ticketsCubit.load(selected);
          final chatFolder = selected.folder.isNotEmpty
              ? selected.folder
              : folder;
          if (chatFolder.isNotEmpty) {
            await gitCubit.load(chatFolder);
          }
        }
      }
    });
  }

  Future<void> _openConversation(ConversationEntity c) async {
    context.read<ConversationsCubit>().select(c.id);
    await context.read<ChatCubit>().openConversation(c);
    if (!mounted) return;
    await context.read<TicketsCubit>().load(c);
    if (!mounted) return;
    final folder = c.folder.isNotEmpty
        ? c.folder
        : context.read<SettingsCubit>().state.settings.defaultFolder;
    await context.read<GitCubit>().load(folder);
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _onPermissionRequest(PermissionUiState perm) async {
    final req = perm.current;
    if (req == null) {
      _permissionDialogId = null;
      return;
    }
    if (_permissionDialogOpen || _permissionDialogId == req.id) return;
    _permissionDialogOpen = true;
    _permissionDialogId = req.id;
    final optionId = await PermissionDialog.show(context, request: req);
    _permissionDialogOpen = false;
    if (!mounted) return;
    if (optionId != null) {
      await context.read<PermissionCubit>().resolve(optionId);
    }
    // Allow re-show if still pending after a failed resolve.
    if (mounted &&
        context.read<PermissionCubit>().state.current?.id == req.id) {
      _permissionDialogId = null;
    }
  }

  Future<void> _newChat() async {
    final settings = context.read<SettingsCubit>().state;
    final folderController = TextEditingController(
      text: settings.settings.defaultFolder,
    );
    final titleController = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          backgroundColor: context.uni.panel,
          title: Text(
            'New chat',
            style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
          ),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: TextField(
                        controller: folderController,
                        decoration: const InputDecoration(
                          labelText: 'Project folder',
                          hintText: '/absolute/path/to/repo',
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: OutlinedButton(
                        onPressed: () async {
                          final path = await context
                              .read<SettingsCubit>()
                              .pickFolderOnly();
                          if (path != null) {
                            folderController.text = path;
                          }
                        },
                        child: const Text('Browse…'),
                      ),
                    ),
                  ],
                ),
                if (settings.recentProjects.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Text(
                      'Recent',
                      style: GoogleFonts.outfit(
                        fontSize: 12,
                        color: context.uni.muted,
                      ),
                    ),
                  ),
                  const SizedBox(height: 4),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 120),
                    child: ListView(
                      shrinkWrap: true,
                      children: [
                        for (final r in settings.recentProjects)
                          ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(
                              p.basename(r),
                              style: GoogleFonts.outfit(fontSize: 13),
                            ),
                            subtitle: Text(
                              r,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.outfit(fontSize: 11),
                            ),
                            onTap: () => folderController.text = r,
                          ),
                      ],
                    ),
                  ),
                ],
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
        );
      },
    );

    if (ok != true || !mounted) return;
    final folder = folderController.text.trim();
    if (folder.isEmpty) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Folder is required')));
      return;
    }
    final settingsCubit = context.read<SettingsCubit>();
    final conversationsCubit = context.read<ConversationsCubit>();
    final chatCubit = context.read<ChatCubit>();
    await settingsCubit.rememberFolder(folder);
    final conv = await conversationsCubit.create(
      folder: folder,
      title: titleController.text.trim().isEmpty
          ? null
          : titleController.text.trim(),
    );
    if (conv != null && mounted) {
      await chatCubit.openConversation(conv);
      if (!mounted) return;
      await context.read<TicketsCubit>().load(conv);
      if (!mounted) return;
      await context.read<GitCubit>().load(folder);
    }
  }

  Future<void> _onFolderDropped(String path) async {
    await context.read<SettingsCubit>().applyProjectFolder(path);
    if (!mounted) return;
    await context.read<GitCubit>().load(path);
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text('Project folder: $path')));
  }

  Future<String?> _browseProjectFolder() async {
    final cubit = context.read<SettingsCubit>();
    final path = await cubit.browseProjectFolder();
    if (!mounted) return path;
    if (path != null && path.trim().isNotEmpty) {
      await context.read<GitCubit>().load(path);
      if (!mounted) return path;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('Project folder: $path')));
      return path;
    }
    final err = cubit.state.error;
    if (err != null && err.isNotEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
    }
    return path;
  }

  @override
  Widget build(BuildContext context) {
    return BlocListener<PermissionCubit, PermissionUiState>(
      listenWhen: (prev, next) => prev.current?.id != next.current?.id,
      listener: (context, state) {
        if (state.current != null) {
          unawaited(_onPermissionRequest(state));
        } else {
          _permissionDialogId = null;
        }
      },
      child: Scaffold(
        backgroundColor: context.uni.bg,
        body: BlocListener<RunCubit, RunUiState>(
          listenWhen: (prev, next) => !prev.canApply && next.canApply,
          listener: (context, state) {
            if (!_rightOpen) setState(() => _rightOpen = true);
          },
          child: Row(
            children: [
              _LeftRail(
                search: _search,
                query: _query,
                projectOpen: _projectOpen,
                onQuery: (q) => setState(() => _query = q.toLowerCase()),
                onToggleProject: () =>
                    setState(() => _projectOpen = !_projectOpen),
                onNewChat: _newChat,
                onSettings: () => context.push('/settings'),
                onFolderDropped: _onFolderDropped,
                onBrowse: _browseProjectFolder,
              ),
              Expanded(
                child: _CenterStage(
                  rightOpen: _rightOpen,
                  onToggleRight: () {
                    setState(() => _rightOpen = !_rightOpen);
                  },
                  onFolderDropped: _onFolderDropped,
                ),
              ),
              if (_rightOpen) const _RightRail(),
            ],
          ),
        ),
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
    required this.onFolderDropped,
    required this.onBrowse,
  });

  final TextEditingController search;
  final String query;
  final bool projectOpen;
  final ValueChanged<String> onQuery;
  final VoidCallback onToggleProject;
  final VoidCallback onNewChat;
  final VoidCallback onSettings;
  final ValueChanged<String> onFolderDropped;
  final Future<String?> Function() onBrowse;

  @override
  Widget build(BuildContext context) {
    final settingsState = context.watch<SettingsCubit>().state;
    final settings = settingsState.settings;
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
                  const UniBrand(logoSize: 28),
                  const Spacer(),
                  BlocBuilder<ThemeCubit, ThemeState>(
                    builder: (context, themeState) {
                      final isLight =
                          themeState.mode == ThemeMode.light ||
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

            // Project switcher (drop target + browse + recents)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: _ProjectCard(
                projectName: projectName,
                folder: folder,
                projectOpen: projectOpen,
                recentProjects: settingsState.recentProjects,
                onToggle: onToggleProject,
                onBrowse: onBrowse,
                onSelectRecent: (path) =>
                    context.read<SettingsCubit>().applyProjectFolder(path),
                onFolderDropped: onFolderDropped,
              ),
            ),
            if (projectOpen)
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
                child: Text(
                  folder.isEmpty
                      ? 'Browse or drop a folder · Settings → General'
                      : folder,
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

            // Round table entry (D036 — separate from chat)
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 12, 10, 0),
              child: Material(
                color: context.uni.panel,
                borderRadius: BorderRadius.circular(10),
                child: InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: () => context.push('/round-table'),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 10,
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.groups_3_rounded,
                          size: 18,
                          color: context.uni.accent,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Round table',
                                style: GoogleFonts.outfit(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                'Multi-agent plan → tickets',
                                style: GoogleFonts.outfit(
                                  fontSize: 10,
                                  color: context.uni.muted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Icon(
                          Icons.chevron_right,
                          size: 16,
                          color: context.uni.muted,
                        ),
                      ],
                    ),
                  ),
                ),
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
                style: GoogleFonts.outfit(
                  fontSize: 13,
                  color: context.uni.text,
                ),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: 'Search chats',
                  prefixIcon: const Icon(Icons.search, size: 16),
                  prefixIconConstraints: const BoxConstraints(
                    minWidth: 32,
                    minHeight: 32,
                  ),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 8,
                  ),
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
                        onTap: () {
                          context
                              .findAncestorStateOfType<_HomePageState>()
                              ?._openConversation(c);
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

class _ProjectCard extends StatefulWidget {
  const _ProjectCard({
    required this.projectName,
    required this.folder,
    required this.projectOpen,
    required this.recentProjects,
    required this.onToggle,
    required this.onBrowse,
    required this.onSelectRecent,
    required this.onFolderDropped,
  });

  final String projectName;
  final String folder;
  final bool projectOpen;
  final List<String> recentProjects;
  final VoidCallback onToggle;
  final Future<String?> Function() onBrowse;
  final ValueChanged<String> onSelectRecent;
  final ValueChanged<String> onFolderDropped;

  @override
  State<_ProjectCard> createState() => _ProjectCardState();
}

class _ProjectCardState extends State<_ProjectCard> {
  bool _dragging = false;

  Future<void> _handleDrop(DropDoneDetails details) async {
    final path = await firstDroppedDirectory(details);
    if (path != null) widget.onFolderDropped(path);
  }

  @override
  Widget build(BuildContext context) {
    return DropTarget(
      onDragEntered: (_) => setState(() => _dragging = true),
      onDragExited: (_) => setState(() => _dragging = false),
      onDragDone: (d) async {
        setState(() => _dragging = false);
        await _handleDrop(d);
      },
      child: Material(
        color: _dragging
            ? context.uni.accent.withValues(alpha: 0.12)
            : context.uni.panel,
        borderRadius: BorderRadius.circular(UniPalette.radius),
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(UniPalette.radius),
            border: Border.all(
              color: _dragging ? context.uni.accent : context.uni.border,
            ),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: InkWell(
                      onTap: widget.onToggle,
                      borderRadius: BorderRadius.circular(8),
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
                              widget.projectName.isNotEmpty
                                  ? widget.projectName[0].toUpperCase()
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
                                  widget.projectName,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: GoogleFonts.outfit(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                    color: context.uni.text,
                                  ),
                                ),
                                Text(
                                  _dragging
                                      ? 'Drop folder to set project'
                                      : widget.folder.isEmpty
                                      ? 'Browse, drop, or pick recent'
                                      : 'Protected · folder icon to change',
                                  style: GoogleFonts.outfit(
                                    fontSize: 11,
                                    color: context.uni.muted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Icon(
                            widget.projectOpen
                                ? Icons.expand_less
                                : Icons.expand_more,
                            size: 16,
                            color: context.uni.muted,
                          ),
                        ],
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Browse project folder',
                    onPressed: () => widget.onBrowse(),
                    icon: const Icon(Icons.folder_open, size: 16),
                    visualDensity: VisualDensity.compact,
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(
                      minWidth: 28,
                      minHeight: 28,
                    ),
                  ),
                  PopupMenuButton<String>(
                    tooltip: 'Recent projects',
                    icon: Icon(
                      Icons.history,
                      size: 16,
                      color: context.uni.muted,
                    ),
                    padding: EdgeInsets.zero,
                    onSelected: (value) {
                      if (value == '__browse__') {
                        widget.onBrowse();
                      } else {
                        widget.onSelectRecent(value);
                      }
                    },
                    itemBuilder: (context) {
                      final items = <PopupMenuEntry<String>>[
                        const PopupMenuItem(
                          value: '__browse__',
                          child: Text('Browse…'),
                        ),
                      ];
                      if (widget.recentProjects.isNotEmpty) {
                        items.add(const PopupMenuDivider());
                        for (final r in widget.recentProjects) {
                          items.add(
                            PopupMenuItem(
                              value: r,
                              child: Text(
                                p.basename(r),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          );
                        }
                      }
                      return items;
                    },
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

// ─── Center stage ───────────────────────────────────────────────────────────

class _CenterStage extends StatelessWidget {
  const _CenterStage({
    required this.rightOpen,
    required this.onToggleRight,
    required this.onFolderDropped,
  });

  final bool rightOpen;
  final VoidCallback onToggleRight;
  final ValueChanged<String> onFolderDropped;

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
                BlocBuilder<TicketsCubit, TicketsUiState>(
                  builder: (context, tickets) {
                    final count =
                        tickets.plan?.tickets.length ??
                        selected?.plan?.tickets.length ??
                        0;
                    if (count == 0) return const SizedBox.shrink();
                    return Padding(
                      padding: const EdgeInsets.only(right: 4),
                      child: ActionChip(
                        avatar: Icon(
                          Icons.view_kanban_outlined,
                          size: 16,
                          color: context.uni.accent,
                        ),
                        label: Text(
                          'Tickets · $count',
                          style: GoogleFonts.outfit(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: context.uni.textSoft,
                          ),
                        ),
                        backgroundColor: context.uni.accentSoft,
                        side: BorderSide(color: context.uni.border),
                        onPressed: () => context.push('/tickets'),
                      ),
                    );
                  },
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
                    final ticketsCubit = context.read<TicketsCubit>();
                    final gitCubit = context.read<GitCubit>();
                    final settingsCubit = context.read<SettingsCubit>();
                    await convCubit.load();
                    final c = convCubit.state.selected;
                    if (c != null) {
                      await chatCubit.openConversation(c);
                      await ticketsCubit.load(c);
                      final folder = c.folder.isNotEmpty
                          ? c.folder
                          : settingsCubit.state.settings.defaultFolder;
                      await gitCubit.load(folder);
                    } else {
                      await gitCubit.refresh();
                    }
                  },
                  icon: const Icon(Icons.refresh, size: 18),
                ),
                PopupMenuButton<void>(
                  tooltip: 'Agents & config',
                  icon: Icon(
                    Icons.more_horiz,
                    size: 18,
                    color: context.uni.mutedStrong,
                  ),
                  itemBuilder: (context) {
                    final chat = context.read<ChatCubit>();
                    final agents = context
                        .read<SettingsCubit>()
                        .state
                        .settings
                        .agents;
                    String nameOf(AgentSelectionEntity? seat, String fallback) {
                      if (seat == null) return fallback;
                      for (final agent in agents) {
                        if (agent.id == seat.agentId) {
                          final model = seat.model;
                          return model == null || model.isEmpty
                              ? agent.name
                              : '${agent.name} · $model';
                        }
                      }
                      return seat.agentId;
                    }

                    return [
                      PopupMenuItem(
                        enabled: false,
                        child: Text(
                          'Agents for this run',
                          style: GoogleFonts.outfit(
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                          ),
                        ),
                      ),
                      PopupMenuItem(
                        enabled: false,
                        child: Text(
                          'Proposer  ${formatSeatShortLabel(nameOf(chat.proposerSelection, 'Proposer'), 'Proposer')}',
                          style: GoogleFonts.outfit(fontSize: 12),
                        ),
                      ),
                      PopupMenuItem(
                        enabled: false,
                        child: Text(
                          'Reviewer  ${formatSeatShortLabel(nameOf(chat.reviewerSelection, 'Reviewer'), 'Reviewer')}',
                          style: GoogleFonts.outfit(fontSize: 12),
                        ),
                      ),
                    ];
                  },
                ),
              ],
            ),
          ),

          BlocBuilder<RunCubit, RunUiState>(
            builder: (context, runState) => LiveStageBar(state: runState),
          ),

          // Timeline
          Expanded(
            child: BlocBuilder<ChatCubit, ChatState>(
              builder: (context, chat) {
                if (chat.conversationId == null && chat.messages.isEmpty) {
                  return _EmptyState(
                    folder: context
                        .watch<SettingsCubit>()
                        .state
                        .settings
                        .defaultFolder,
                    onPick: (recipeId, suggestion) {
                      final chat = context.read<ChatCubit>();
                      chat.setRecipeId(recipeId);
                      if (suggestion.isNotEmpty) {
                        chat.setComposerText(suggestion);
                      }
                    },
                    onFolderDropped: onFolderDropped,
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
              final folder = context.watch<ChatCubit>().state.folder;
              final settingsFolder = context
                  .watch<SettingsCubit>()
                  .state
                  .settings
                  .defaultFolder;
              final projectFolder = folder.isNotEmpty ? folder : settingsFolder;
              return RunSummaryCard(
                state: runState,
                onApply: () => context.read<RunCubit>().apply(),
                onCancel: () => context.read<RunCubit>().cancel(),
                onReviewResponse: runState.runId == null
                    ? null
                    : () async {
                        final chat = context.read<ChatCubit>();
                        final agents = context
                            .read<SettingsCubit>()
                            .state
                            .settings
                            .agents;
                        final picked = await pickAgentSeat(
                          context,
                          title: 'Get reviewed',
                          confirmLabel: 'Review',
                          agents: agents,
                          initial:
                              chat.reviewerSelection ?? chat.proposerSelection,
                        );
                        if (picked == null || !context.mounted) return;
                        await chat.reviewResponse(
                          runState.runId!,
                          reviewer: picked,
                        );
                      },
                onCreateTickets: runState.runId == null
                    ? null
                    : () => context.read<ChatCubit>().createTickets(
                        runState.runId!,
                      ),
                onExecuteTickets: () async {
                  final chat = context.read<ChatCubit>();
                  final agents = context
                      .read<SettingsCubit>()
                      .state
                      .settings
                      .agents;
                  final picked = await pickExecuteSeats(
                    context,
                    agents: agents,
                    executor: chat.proposerSelection,
                    reviewer: chat.reviewerSelection ?? chat.proposerSelection,
                  );
                  if (picked == null || !context.mounted) return;
                  await chat.executeTickets(
                    executor: picked.$1,
                    reviewer: picked.$2,
                  );
                },
                onReviewChanges: runState.runId == null
                    ? null
                    : () => pushDiffInspector(
                        context,
                        runId: runState.runId!,
                        folder: projectFolder,
                      ),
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
                recipeId: chat.recipeId,
                castLabels: chatCubit.castStripLabels,
                safety: chatCubit.safetyLabel(runState),
                sending: chat.sending,
                onTextChanged: chatCubit.setComposerText,
                onModeChanged: chatCubit.setMode,
                onWorkflowChanged: chatCubit.setWorkflowId,
                onRecipeChanged: chatCubit.setRecipeId,
                onSend: chatCubit.send,
                agents: settingsState.settings.agents,
                proposer: chatCubit.proposerSelection,
                reviewer: chatCubit.reviewerSelection,
                onProposerChanged: chatCubit.setProposer,
                onReviewerChanged: chatCubit.setReviewer,
                clarifyFirst: settingsState.settings.clarifyFirst,
                onClarifyChanged: (v) => context
                    .read<SettingsCubit>()
                    .patchPipeline(clarifyFirst: v),
                onStop: runState.isActive || chat.sending
                    ? () => context.read<RunCubit>().cancel()
                    : null,
              );
            },
          ),

          Builder(
            builder: (context) {
              final chatCubit = context.watch<ChatCubit>();
              final runState = context.watch<RunCubit>().state;
              final folder = chatCubit.state.folder.isNotEmpty
                  ? chatCubit.state.folder
                  : context.watch<SettingsCubit>().state.settings.defaultFolder;
              return GitStatusBar(
                safety: chatCubit.safetyLabel(runState),
                path: folder,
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
            final folder = context.watch<ChatCubit>().state.folder;
            final settingsFolder = context
                .watch<SettingsCubit>()
                .state
                .settings
                .defaultFolder;
            final projectFolder = folder.isNotEmpty ? folder : settingsFolder;
            final canReview =
                runState.runId != null &&
                (runState.changeCount > 0 || runState.canApply);

            return DefaultTabController(
              length: 2,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TabBar(
                    labelColor: context.uni.text,
                    unselectedLabelColor: context.uni.muted,
                    indicatorColor: context.uni.accent,
                    labelStyle: GoogleFonts.outfit(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                    tabs: [
                      Tab(text: 'Changes ${runState.changeCount}'),
                      const Tab(text: 'Status'),
                    ],
                  ),
                  Expanded(
                    child: TabBarView(
                      children: [
                        Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Pending changes',
                                style: GoogleFonts.outfit(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                  color: context.uni.mutedStrong,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                runState.changeCount == 0
                                    ? 'No patch yet — Ship carefully to produce isolated changes'
                                    : '${runState.changeCount} file(s) in patch bundle',
                                style: GoogleFonts.outfit(
                                  fontSize: 13,
                                  color: context.uni.textSoft,
                                ),
                              ),
                              if (canReview) ...[
                                const SizedBox(height: 12),
                                SizedBox(
                                  width: double.infinity,
                                  child: OutlinedButton(
                                    onPressed: () => pushDiffInspector(
                                      context,
                                      runId: runState.runId!,
                                      folder: projectFolder,
                                    ),
                                    child: const Text('Open full diff'),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.all(14),
                          child: Text(
                            runState.stageLabel ??
                                'Status appears while a run is active',
                            style: GoogleFonts.outfit(
                              fontSize: 13,
                              color: context.uni.textSoft,
                            ),
                          ),
                        ),
                      ],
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

class _EmptyState extends StatefulWidget {
  const _EmptyState({
    required this.folder,
    required this.onPick,
    required this.onFolderDropped,
  });

  final String folder;
  final void Function(String recipeId, String suggestion) onPick;
  final ValueChanged<String> onFolderDropped;

  @override
  State<_EmptyState> createState() => _EmptyStateState();
}

class _EmptyStateState extends State<_EmptyState> {
  bool _dragging = false;

  String get _projectDisplay {
    if (widget.folder.isEmpty) return 'No project selected';
    final parts = widget.folder
        .split(RegExp(r'[/\\]'))
        .where((s) => s.isNotEmpty)
        .toList();
    if (parts.length <= 2) return parts.join('/');
    return parts.sublist(parts.length - 2).join('/');
  }

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    const cards = [
      (
        id: 'builtin.quick_qa',
        icon: '💬',
        title: 'Ask',
        body:
            'Understand architecture, trace call flows, or ask technical questions.',
        suggestion:
            'Explain how this project is structured and its main entrypoints.',
      ),
      (
        id: 'builtin.plan_change',
        icon: '📋',
        title: 'Plan',
        body:
            'Write a human plan first. Create tickets and Execute when you are ready.',
        suggestion: 'Make a plan for ',
      ),
    ];

    return DropTarget(
      onDragEntered: (_) => setState(() => _dragging = true),
      onDragExited: (_) => setState(() => _dragging = false),
      onDragDone: (details) async {
        setState(() => _dragging = false);
        final path = await firstDroppedDirectory(details);
        if (path != null) widget.onFolderDropped(path);
      },
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 704),
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 120),
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: _dragging ? uni.accent : Colors.transparent,
                  width: 2,
                ),
                color: _dragging
                    ? uni.accent.withValues(alpha: 0.06)
                    : Colors.transparent,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const UniLogo(size: 52),
                  const SizedBox(height: 18),
                  Text(
                    _dragging
                        ? 'Drop a project folder here'
                        : 'What would you like to build?',
                    textAlign: TextAlign.center,
                    style: GoogleFonts.outfit(
                      fontSize: 23,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -0.3,
                      color: uni.text,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Isolated ACP multi-agent workflow. Safe edits, concrete state review, journaled apply.',
                    textAlign: TextAlign.center,
                    style: GoogleFonts.outfit(
                      fontSize: 14,
                      height: 1.55,
                      color: uni.muted,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: uni.panelSoft,
                      borderRadius: BorderRadius.circular(
                        UniPalette.radiusPill,
                      ),
                      border: Border.all(color: uni.border),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '●',
                          style: TextStyle(fontSize: 8, color: uni.success),
                        ),
                        const SizedBox(width: 6),
                        Text(
                          _projectDisplay,
                          style: GoogleFonts.ibmPlexMono(
                            fontSize: 12,
                            color: uni.textSoft,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 28),
                  GridView.count(
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    crossAxisCount: 2,
                    mainAxisSpacing: 12,
                    crossAxisSpacing: 12,
                    childAspectRatio: 2.4,
                    children: [
                      for (final card in cards)
                        Material(
                          color: uni.panel,
                          borderRadius: BorderRadius.circular(
                            UniPalette.radiusLg,
                          ),
                          child: InkWell(
                            onTap: () =>
                                widget.onPick(card.id, card.suggestion),
                            borderRadius: BorderRadius.circular(
                              UniPalette.radiusLg,
                            ),
                            child: Container(
                              padding: const EdgeInsets.fromLTRB(
                                14,
                                14,
                                14,
                                12,
                              ),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(
                                  UniPalette.radiusLg,
                                ),
                                border: Border.all(color: uni.border),
                              ),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    card.icon,
                                    style: const TextStyle(fontSize: 20),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          card.title,
                                          style: GoogleFonts.outfit(
                                            fontSize: 14,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                        const SizedBox(height: 4),
                                        Text(
                                          card.body,
                                          maxLines: 3,
                                          overflow: TextOverflow.ellipsis,
                                          style: GoogleFonts.outfit(
                                            fontSize: 12,
                                            height: 1.4,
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
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

List<_SeatOption> _seatOptions(List<AgentProfileEntity> agents) {
  final out = <_SeatOption>[];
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
      out.add(
        _SeatOption(
          selection: AgentSelectionEntity(agentId: agent.id, model: configured),
          label: configured == null || configured.isEmpty
              ? agent.name
              : '${agent.name} · $configured',
        ),
      );
      continue;
    }
    for (final model in models) {
      out.add(
        _SeatOption(
          selection: AgentSelectionEntity(agentId: agent.id, model: model.id),
          label:
              '${agent.name} · ${model.name.isEmpty ? model.id : model.name}',
        ),
      );
    }
  }
  return out;
}

class _SeatOption {
  const _SeatOption({required this.selection, required this.label});
  final AgentSelectionEntity selection;
  final String label;
  String get key => '${selection.agentId}\u0000${selection.model ?? ''}';
}

Future<AgentSelectionEntity?> pickAgentSeat(
  BuildContext context, {
  required String title,
  required String confirmLabel,
  required List<AgentProfileEntity> agents,
  AgentSelectionEntity? initial,
}) async {
  final options = _seatOptions(agents);
  if (options.isEmpty) return initial;
  var current = options
      .where(
        (item) =>
            item.selection.agentId == initial?.agentId &&
            (initial?.model == null || item.selection.model == initial?.model),
      )
      .firstOrNull;
  current ??= options.first;
  return showDialog<AgentSelectionEntity>(
    context: context,
    builder: (context) {
      return AlertDialog(
        title: Text(title),
        content: DropdownButtonFormField<String>(
          initialValue: current!.key,
          items: [
            for (final option in options)
              DropdownMenuItem(value: option.key, child: Text(option.label)),
          ],
          onChanged: (value) {
            current = options.where((item) => item.key == value).firstOrNull;
          },
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, current?.selection),
            child: Text(confirmLabel),
          ),
        ],
      );
    },
  );
}

Future<(AgentSelectionEntity, AgentSelectionEntity)?> pickExecuteSeats(
  BuildContext context, {
  required List<AgentProfileEntity> agents,
  required AgentSelectionEntity executor,
  AgentSelectionEntity? reviewer,
}) async {
  final options = _seatOptions(agents);
  if (options.isEmpty) return (executor, reviewer ?? executor);
  var currentExecutor = options
      .where((item) => item.selection.agentId == executor.agentId)
      .firstOrNull;
  currentExecutor ??= options.first;
  var currentReviewer = options
      .where((item) => item.selection.agentId == reviewer?.agentId)
      .firstOrNull;
  currentReviewer ??= options.first;
  return showDialog<(AgentSelectionEntity, AgentSelectionEntity)>(
    context: context,
    builder: (context) {
      return AlertDialog(
        title: const Text('Execute ticket'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            DropdownButtonFormField<String>(
              initialValue: currentExecutor!.key,
              decoration: const InputDecoration(labelText: 'Executor'),
              items: [
                for (final option in options)
                  DropdownMenuItem(
                    value: option.key,
                    child: Text(option.label),
                  ),
              ],
              onChanged: (value) {
                currentExecutor = options
                    .where((item) => item.key == value)
                    .firstOrNull;
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: currentReviewer!.key,
              decoration: const InputDecoration(labelText: 'Concrete reviewer'),
              items: [
                for (final option in options)
                  DropdownMenuItem(
                    value: option.key,
                    child: Text(option.label),
                  ),
              ],
              onChanged: (value) {
                currentReviewer = options
                    .where((item) => item.key == value)
                    .firstOrNull;
              },
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, (
              currentExecutor!.selection,
              currentReviewer!.selection,
            )),
            child: const Text('Execute'),
          ),
        ],
      );
    },
  );
}

/// First directory path from a desktop drop (absolute).
Future<String?> firstDroppedDirectory(DropDoneDetails details) async {
  for (final item in details.files) {
    if (item is DropItemDirectory) {
      final path = item.path.trim();
      if (path.isNotEmpty) return path;
    }
  }
  for (final item in details.files) {
    final path = item.path.trim();
    if (path.isNotEmpty) return path;
  }
  return null;
}
