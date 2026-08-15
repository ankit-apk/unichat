import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/safety_state.dart';
import '../bloc/git/git_cubit.dart';
import 'safety_badge.dart';

/// Compact git branch chip — branch · path · safety (web `.status-bar`).
class GitStatusBar extends StatelessWidget {
  const GitStatusBar({
    super.key,
    this.safety,
    this.path = '',
  });

  final SafetyState? safety;
  final String path;

  Future<void> _promptCreateBranch(BuildContext context) async {
    final controller = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          backgroundColor: context.uni.panel,
          title: Text(
            'New branch',
            style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
          ),
          content: TextField(
            controller: controller,
            autofocus: true,
            decoration: const InputDecoration(
              labelText: 'Branch name',
              hintText: 'feature/…',
            ),
            onSubmitted: (v) => Navigator.pop(ctx, v.trim()),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, controller.text.trim()),
              child: const Text('Create'),
            ),
          ],
        );
      },
    );
    if (name == null || name.isEmpty || !context.mounted) return;
    await context.read<GitCubit>().createBranch(name);
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<GitCubit, GitUiState>(
      builder: (context, state) {
        if (!state.visible && !state.loading) {
          return _bar(
            context,
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    state.error ??
                        (state.folder.isEmpty
                            ? (path.isEmpty ? 'No project' : path)
                            : 'Not a git repository'),
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      color: context.uni.muted,
                    ),
                  ),
                ),
                if (safety != null) SafetyBadge(state: safety!),
              ],
            ),
          );
        }

        final branch = state.branch ?? '…';
        final items = <String>{
          if (state.branch != null) state.branch!,
          ...state.branches,
        }.toList()
          ..sort();

        return _bar(
          context,
          child: Row(
            children: [
              Icon(
                Icons.account_tree_outlined,
                size: 14,
                color: context.uni.mutedStrong,
              ),
              const SizedBox(width: 6),
              if (state.loading || state.busy)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: SizedBox(
                    width: 12,
                    height: 12,
                    child: CircularProgressIndicator(
                      strokeWidth: 1.5,
                      color: context.uni.muted,
                    ),
                  ),
                ),
              Flexible(
                child: Text(
                  branch,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.outfit(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: context.uni.textSoft,
                  ),
                ),
              ),
              if (state.dirty) ...[
                const SizedBox(width: 6),
                Tooltip(
                  message: 'Working tree dirty',
                  child: Text(
                    '●',
                    style: TextStyle(
                      fontSize: 10,
                      color: context.uni.warning,
                      height: 1,
                    ),
                  ),
                ),
              ],
              if (state.ahead > 0 || state.behind > 0) ...[
                const SizedBox(width: 6),
                Text(
                  [
                    if (state.ahead > 0) '↑${state.ahead}',
                    if (state.behind > 0) '↓${state.behind}',
                  ].join(' '),
                  style: GoogleFonts.outfit(
                    fontSize: 11,
                    color: context.uni.muted,
                  ),
                ),
              ],
              const SizedBox(width: 8),
              if (items.isNotEmpty)
                PopupMenuButton<String>(
                  tooltip: 'Switch branch',
                  enabled: !state.busy,
                  padding: EdgeInsets.zero,
                  onSelected: (b) {
                    if (b == '__create__') {
                      _promptCreateBranch(context);
                    } else {
                      context.read<GitCubit>().checkout(b);
                    }
                  },
                  itemBuilder: (ctx) => [
                    for (final b in items)
                      PopupMenuItem(
                        value: b,
                        child: Row(
                          children: [
                            if (b == state.branch)
                              Icon(
                                Icons.check,
                                size: 14,
                                color: context.uni.accent,
                              )
                            else
                              const SizedBox(width: 14),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                b,
                                overflow: TextOverflow.ellipsis,
                                style: GoogleFonts.outfit(fontSize: 13),
                              ),
                            ),
                          ],
                        ),
                      ),
                    const PopupMenuDivider(),
                    PopupMenuItem(
                      value: '__create__',
                      child: Text(
                        'Create branch…',
                        style: GoogleFonts.outfit(
                          fontSize: 13,
                          color: context.uni.accent,
                        ),
                      ),
                    ),
                  ],
                  child: Icon(
                    Icons.expand_more,
                    size: 16,
                    color: context.uni.muted,
                  ),
                ),
              IconButton(
                tooltip: 'Refresh git status',
                visualDensity: VisualDensity.compact,
                iconSize: 16,
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                onPressed: state.busy
                    ? null
                    : () => context.read<GitCubit>().refresh(),
                icon: Icon(Icons.refresh, color: context.uni.muted),
              ),
              if (state.error != null) ...[
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    state.error!,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      color: context.uni.danger,
                    ),
                  ),
                ),
              ],
              const Spacer(),
              if (path.isNotEmpty)
                Flexible(
                  child: Text(
                    path,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.right,
                    style: GoogleFonts.ibmPlexMono(
                      fontSize: 11,
                      color: context.uni.muted,
                    ),
                  ),
                ),
              if (safety != null) ...[
                const SizedBox(width: 12),
                SafetyBadge(state: safety!),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _bar(BuildContext context, {required Widget child}) {
    return Container(
      height: 32,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        color: context.uni.panelSoft,
        border: Border(top: BorderSide(color: context.uni.border)),
      ),
      alignment: Alignment.centerLeft,
      child: child,
    );
  }
}
