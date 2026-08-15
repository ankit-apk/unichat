import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:multi_split_view/multi_split_view.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path/path.dart' as p;

import '../../core/theme/app_theme.dart';
import '../../domain/entities/diff.dart';
import '../../domain/services/line_diff.dart';
import '../bloc/diff/diff_cubit.dart';
import '../bloc/run/run_cubit.dart';

/// Full-screen Diff Inspector for a single run (`/diff/:runId`).
class DiffPage extends StatefulWidget {
  const DiffPage({
    super.key,
    required this.runId,
    this.projectFolder,
  });

  final String runId;
  final String? projectFolder;

  @override
  State<DiffPage> createState() => _DiffPageState();
}

class _DiffPageState extends State<DiffPage> {
  late final MultiSplitViewController _splitController;

  @override
  void initState() {
    super.initState();
    _splitController = MultiSplitViewController(
      areas: [
        Area(data: 'files', size: 280, min: 180),
        Area(data: 'diff', flex: 1, min: 320),
      ],
    );
    final cubit = context.read<DiffCubit>();
    if (widget.projectFolder != null && widget.projectFolder!.isNotEmpty) {
      cubit.setProjectFolder(widget.projectFolder);
    }
    cubit.load(widget.runId);
  }

  @override
  void dispose() {
    _splitController.dispose();
    super.dispose();
  }

  Future<void> _apply({required bool force}) async {
    final cubit = context.read<DiffCubit>();
    final ok = force ? await cubit.forceApply() : await cubit.applySelected();
    if (!mounted) return;
    if (ok) {
      context.read<RunCubit>().markApplied();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            force ? 'Force-applied selected files' : 'Applied selected files',
          ),
        ),
      );
      context.pop(true);
    }
  }

  Future<void> _openInOs() async {
    final state = context.read<DiffCubit>().state;
    final folder = state.projectFolder;
    final path = state.selectedPath;
    if (folder == null || folder.isEmpty || path == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('No project folder or file selected')),
      );
      return;
    }
    final full = p.join(folder, path);
    final result = await OpenFilex.open(full);
    if (!mounted) return;
    if (result.type != ResultType.done) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not open: ${result.message}')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;

    return Scaffold(
      backgroundColor: uni.bg,
      appBar: AppBar(
        title: Text(
          'Diff Inspector',
          style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
        ),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: () {
            if (context.canPop()) {
              context.pop();
            } else {
              context.go('/');
            }
          },
        ),
        actions: [
          BlocBuilder<DiffCubit, DiffUiState>(
            builder: (context, state) {
              return Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: state.sideBySide ? 'Unified view' : 'Side-by-side',
                    onPressed: () => context
                        .read<DiffCubit>()
                        .setSideBySide(!state.sideBySide),
                    icon: Icon(
                      state.sideBySide
                          ? Icons.view_agenda_outlined
                          : Icons.view_column_outlined,
                      size: 20,
                    ),
                  ),
                  IconButton(
                    tooltip: 'Open in OS',
                    onPressed: state.selectedPath == null ||
                            state.projectFolder == null ||
                            state.projectFolder!.isEmpty
                        ? null
                        : _openInOs,
                    icon: const Icon(Icons.open_in_new, size: 20),
                  ),
                  const SizedBox(width: 4),
                  TextButton(
                    onPressed: state.applying || state.selectedCount == 0
                        ? null
                        : () => _apply(force: true),
                    child: Text(
                      'Force apply',
                      style: GoogleFonts.outfit(
                        color: state.applying || state.selectedCount == 0
                            ? uni.muted
                            : uni.warning,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Padding(
                    padding: const EdgeInsets.only(right: 12),
                    child: FilledButton(
                      onPressed: state.applying || state.selectedCount == 0
                          ? null
                          : () => _apply(force: false),
                      child: Text(
                        state.applying
                            ? 'Applying…'
                            : 'Apply selected (${state.selectedCount})',
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        ],
      ),
      body: BlocBuilder<DiffCubit, DiffUiState>(
        builder: (context, state) {
          if (state.loading && state.payload == null) {
            return const Center(
              child: CircularProgressIndicator(strokeWidth: 2),
            );
          }
          if (state.error != null && state.payload == null) {
            return Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    state.error!,
                    style: GoogleFonts.outfit(color: uni.danger),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: () =>
                        context.read<DiffCubit>().load(widget.runId),
                    child: const Text('Retry'),
                  ),
                ],
              ),
            );
          }

          return Column(
            children: [
              if (state.error != null)
                Material(
                  color: uni.danger.withValues(alpha: 0.12),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            state.error!,
                            style: GoogleFonts.outfit(
                              fontSize: 13,
                              color: uni.danger,
                            ),
                          ),
                        ),
                        TextButton(
                          onPressed: () =>
                              context.read<DiffCubit>().clearError(),
                          child: const Text('Dismiss'),
                        ),
                      ],
                    ),
                  ),
                ),
              Expanded(
                child: MultiSplitViewTheme(
                  data: MultiSplitViewThemeData(
                    dividerThickness: 4,
                    dividerPainter: DividerPainters.grooved1(
                      color: uni.border,
                      highlightedColor: uni.accent,
                    ),
                  ),
                  child: MultiSplitView(
                    controller: _splitController,
                    builder: (context, area) {
                      if (area.data == 'files') {
                        return _FileListPane(state: state);
                      }
                      return _DiffContentPane(state: state);
                    },
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

// ─── File list ──────────────────────────────────────────────────────────────

class _FileListPane extends StatelessWidget {
  const _FileListPane({required this.state});

  final DiffUiState state;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final files = state.payload?.files ?? const <FileDiffEntity>[];
    final cubit = context.read<DiffCubit>();

    return ColoredBox(
      color: uni.panelSoft,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
            child: Row(
              children: [
                Text(
                  'FILES',
                  style: GoogleFonts.outfit(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.08,
                    color: uni.muted,
                  ),
                ),
                const Spacer(),
                Text(
                  '${state.selectedCount}/${files.length}',
                  style: GoogleFonts.outfit(fontSize: 11, color: uni.muted),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: Row(
              children: [
                TextButton(
                  onPressed: files.isEmpty ? null : cubit.selectAll,
                  child: Text(
                    'All',
                    style: GoogleFonts.outfit(fontSize: 12),
                  ),
                ),
                TextButton(
                  onPressed: files.isEmpty ? null : cubit.selectNone,
                  child: Text(
                    'None',
                    style: GoogleFonts.outfit(fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
          Divider(height: 1, color: uni.border),
          Expanded(
            child: files.isEmpty
                ? Center(
                    child: Text(
                      'No file changes',
                      style: GoogleFonts.outfit(
                        fontSize: 13,
                        color: uni.muted,
                      ),
                    ),
                  )
                : ListView.builder(
                    itemCount: files.length,
                    itemBuilder: (context, i) {
                      final f = files[i];
                      final selected = state.selectedPath == f.path;
                      final checked = state.selectedPaths.contains(f.path);
                      return Material(
                        color: selected ? uni.panelActive : Colors.transparent,
                        child: InkWell(
                          onTap: () => cubit.selectFile(f.path),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 6,
                            ),
                            child: Row(
                              children: [
                                SizedBox(
                                  width: 28,
                                  height: 28,
                                  child: Checkbox(
                                    value: checked,
                                    visualDensity: VisualDensity.compact,
                                    onChanged: (_) => cubit.togglePath(f.path),
                                  ),
                                ),
                                _OpBadge(op: f.op),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    f.path,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: GoogleFonts.outfit(
                                      fontSize: 12,
                                      fontWeight: selected
                                          ? FontWeight.w600
                                          : FontWeight.w400,
                                      color: uni.textSoft,
                                    ),
                                  ),
                                ),
                                if (f.binary)
                                  Icon(
                                    Icons.memory,
                                    size: 14,
                                    color: uni.muted,
                                  ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _OpBadge extends StatelessWidget {
  const _OpBadge({required this.op});

  final DiffOp op;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final (label, color) = switch (op) {
      DiffOp.add => ('A', uni.success),
      DiffOp.delete => ('D', uni.danger),
      DiffOp.rename => ('R', uni.teal),
      DiffOp.modify => ('M', uni.warning),
    };
    return Container(
      width: 20,
      height: 20,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: GoogleFonts.outfit(
          fontSize: 10,
          fontWeight: FontWeight.w800,
          color: color,
        ),
      ),
    );
  }
}

// ─── Diff content ───────────────────────────────────────────────────────────

class _DiffContentPane extends StatelessWidget {
  const _DiffContentPane({required this.state});

  final DiffUiState state;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final file = state.selectedFile;

    if (file == null) {
      return Center(
        child: Text(
          'Select a file to inspect',
          style: GoogleFonts.outfit(fontSize: 14, color: uni.muted),
        ),
      );
    }

    return ColoredBox(
      color: uni.bg,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            decoration: BoxDecoration(
              color: uni.panel,
              border: Border(bottom: BorderSide(color: uni.border)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  file.path,
                  style: GoogleFonts.outfit(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: uni.text,
                  ),
                ),
                if (file.fromPath != null && file.fromPath!.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    'from ${file.fromPath}',
                    style: GoogleFonts.outfit(fontSize: 12, color: uni.muted),
                  ),
                ],
                if (file.note != null && file.note!.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    file.note!,
                    style: GoogleFonts.outfit(
                      fontSize: 12,
                      color: uni.mutedStrong,
                    ),
                  ),
                ],
              ],
            ),
          ),
          Expanded(child: _buildBody(context, file)),
        ],
      ),
    );
  }

  Widget _buildBody(BuildContext context, FileDiffEntity file) {
    final uni = context.uni;

    if (file.binary) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            file.note?.isNotEmpty == true
                ? file.note!
                : 'Binary file — content not shown',
            textAlign: TextAlign.center,
            style: GoogleFonts.outfit(fontSize: 14, color: uni.mutedStrong),
          ),
        ),
      );
    }

    final hasTexts = (file.beforeText != null && file.beforeText!.isNotEmpty) ||
        (file.afterText != null && file.afterText!.isNotEmpty);

    if (!hasTexts) {
      final unified = file.unified;
      if (unified.isEmpty) {
        return Center(
          child: Text(
            file.note?.isNotEmpty == true
                ? file.note!
                : 'No textual diff available',
            style: GoogleFonts.outfit(fontSize: 14, color: uni.muted),
          ),
        );
      }
      return _UnifiedFallback(text: unified);
    }

    final rows = lineDiff(file.beforeText, file.afterText);
    if (state.sideBySide) {
      return _SideBySideDiff(rows: rows);
    }
    return _UnifiedDiff(rows: rows);
  }
}

class _UnifiedFallback extends StatelessWidget {
  const _UnifiedFallback({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return Scrollbar(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(12),
        child: SelectableText(
          text,
          style: GoogleFonts.robotoMono(
            fontSize: 12,
            height: 1.45,
            color: uni.textSoft,
          ),
        ),
      ),
    );
  }
}

class _UnifiedDiff extends StatelessWidget {
  const _UnifiedDiff({required this.rows});

  final List<({String kind, String text})> rows;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return ListView.builder(
      padding: const EdgeInsets.symmetric(vertical: 4),
      itemCount: rows.length,
      itemBuilder: (context, i) {
        final row = rows[i];
        final bg = switch (row.kind) {
          'add' => uni.success.withValues(alpha: 0.12),
          'del' => uni.danger.withValues(alpha: 0.12),
          _ => Colors.transparent,
        };
        final prefix = switch (row.kind) {
          'add' => '+',
          'del' => '-',
          _ => ' ',
        };
        final color = switch (row.kind) {
          'add' => uni.success,
          'del' => uni.danger,
          _ => uni.textSoft,
        };
        return ColoredBox(
          color: bg,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 1),
            child: Text.rich(
              TextSpan(
                style: GoogleFonts.robotoMono(
                  fontSize: 12,
                  height: 1.45,
                  color: color,
                ),
                children: [
                  TextSpan(
                    text: prefix,
                    style: TextStyle(color: color.withValues(alpha: 0.7)),
                  ),
                  TextSpan(text: row.text),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _SideBySideDiff extends StatelessWidget {
  const _SideBySideDiff({required this.rows});

  final List<({String kind, String text})> rows;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    // Expand each LCS row into before/after cells.
    final left = <({String kind, String text})>[];
    final right = <({String kind, String text})>[];
    for (final row in rows) {
      switch (row.kind) {
        case 'del':
          left.add(row);
          right.add((kind: 'pad', text: ''));
        case 'add':
          left.add((kind: 'pad', text: ''));
          right.add(row);
        default:
          left.add(row);
          right.add(row);
      }
    }
    final n = left.length;

    return Row(
      children: [
        Expanded(
          child: _SideColumn(
            title: 'Before',
            rows: left,
            lineCount: n,
            border: Border(right: BorderSide(color: uni.border)),
          ),
        ),
        Expanded(
          child: _SideColumn(
            title: 'After',
            rows: right,
            lineCount: n,
          ),
        ),
      ],
    );
  }
}

class _SideColumn extends StatelessWidget {
  const _SideColumn({
    required this.title,
    required this.rows,
    required this.lineCount,
    this.border,
  });

  final String title;
  final List<({String kind, String text})> rows;
  final int lineCount;
  final Border? border;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return DecoratedBox(
      decoration: BoxDecoration(border: border),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            color: uni.panelSoft,
            child: Text(
              title,
              style: GoogleFonts.outfit(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: uni.muted,
              ),
            ),
          ),
          Expanded(
            child: ListView.builder(
              padding: const EdgeInsets.symmetric(vertical: 4),
              itemCount: lineCount,
              itemBuilder: (context, i) {
                final row = rows[i];
                final bg = switch (row.kind) {
                  'add' => uni.success.withValues(alpha: 0.12),
                  'del' => uni.danger.withValues(alpha: 0.12),
                  'pad' => uni.panelSoft.withValues(alpha: 0.5),
                  _ => Colors.transparent,
                };
                final color = switch (row.kind) {
                  'add' => uni.success,
                  'del' => uni.danger,
                  'pad' => uni.muted,
                  _ => uni.textSoft,
                };
                return ColoredBox(
                  color: bg,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 1,
                    ),
                    child: Text(
                      row.text.isEmpty && row.kind == 'pad' ? ' ' : row.text,
                      style: GoogleFonts.robotoMono(
                        fontSize: 12,
                        height: 1.45,
                        color: color,
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
