import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/cast_row.dart';
import '../../domain/entities/run.dart';
import '../bloc/run/run_cubit.dart';
import 'evidence_dialog.dart';

/// Durable run outcome card — web `.run-summary`.
class RunSummaryCard extends StatelessWidget {
  const RunSummaryCard({
    super.key,
    required this.state,
    required this.onApply,
    required this.onCancel,
    this.onReviewChanges,
    this.onReviewResponse,
    this.onCreateTickets,
    this.onExecuteTickets,
  });

  final RunUiState state;
  final VoidCallback onApply;
  final VoidCallback onCancel;

  /// Opens Diff Inspector when a run has a patch to review.
  final VoidCallback? onReviewChanges;
  final VoidCallback? onReviewResponse;
  final VoidCallback? onCreateTickets;
  final VoidCallback? onExecuteTickets;

  bool get _visible =>
      state.runId != null ||
      state.stageLabel != null ||
      state.castRows.isNotEmpty ||
      state.canApply ||
      state.canReviewResponse ||
      state.canCreateTickets ||
      state.canExecuteTickets ||
      state.error != null;

  bool get _canReview =>
      onReviewChanges != null &&
      state.runId != null &&
      (state.changeCount > 0 || state.canApply);

  @override
  Widget build(BuildContext context) {
    if (!_visible) return const SizedBox.shrink();

    final isError =
        state.phase == RunState.failed ||
        state.phase == RunState.quarantined ||
        state.error != null;
    final isWarning =
        state.phase == RunState.awaitingMoreCycles ||
        state.phase == RunState.awaitingPermission;
    final title = state.canReviewResponse
        ? 'Proposer finished'
        : state.stageLabel ??
              (state.canApply
                  ? 'Ready to apply'
                  : state.phase == RunState.completed
                  ? 'Complete'
                  : 'Run');
    final subtitle = state.canReviewResponse
        ? 'Run the selected reviewer for a second opinion.'
        : state.error ??
              (state.changeCount > 0
                  ? '${state.changeCount} change(s) in isolation'
                  : null);
    final canCancel = state.isActive || state.applying;

    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: context.uni.panel,
          borderRadius: BorderRadius.circular(UniPalette.radiusLg),
          border: Border.all(color: context.uni.border),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  _icon(context, isError: isError, isWarning: isWarning),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          style: GoogleFonts.outfit(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: context.uni.text,
                          ),
                        ),
                        if (subtitle != null) ...[
                          const SizedBox(height: 2),
                          Text(
                            subtitle,
                            style: GoogleFonts.outfit(
                              fontSize: 12,
                              color: context.uni.mutedStrong,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
              if (state.castRows.isNotEmpty) ...[
                const SizedBox(height: 10),
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: context.uni.panelSoft,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: context.uni.border),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    child: Column(
                      children: [
                        for (final row in state.castRows)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 3),
                            child: Row(
                              children: [
                                _castDot(context, row.state),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    row.label,
                                    style: GoogleFonts.outfit(
                                      fontSize: 12,
                                      fontWeight:
                                          row.state == CastRowState.active
                                          ? FontWeight.w600
                                          : FontWeight.w400,
                                      color: row.state == CastRowState.pending
                                          ? context.uni.muted
                                          : context.uni.textSoft,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ],
              if (state.canApply ||
                  state.canReviewResponse ||
                  canCancel ||
                  _canReview ||
                  state.runId != null) ...[
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (state.canReviewResponse && onReviewResponse != null)
                      FilledButton.icon(
                        onPressed: onReviewResponse,
                        icon: const Icon(Icons.fact_check_outlined, size: 16),
                        label: const Text('Get reviewed'),
                      ),
                    if (state.canCreateTickets && onCreateTickets != null)
                      OutlinedButton.icon(
                        onPressed: onCreateTickets,
                        icon: const Icon(Icons.playlist_add_outlined, size: 16),
                        label: const Text('Create tickets'),
                      ),
                    if (state.canExecuteTickets && onExecuteTickets != null)
                      FilledButton.icon(
                        onPressed: onExecuteTickets,
                        icon: const Icon(Icons.play_arrow_rounded, size: 16),
                        label: const Text('Execute'),
                      ),
                    if (_canReview)
                      OutlinedButton.icon(
                        onPressed: onReviewChanges,
                        icon: const Icon(Icons.difference_outlined, size: 16),
                        label: const Text('Review changes'),
                      ),
                    if (state.canApply)
                      FilledButton(
                        onPressed: state.applying ? null : onApply,
                        child: Text(
                          state.applying ? 'Applying…' : 'Apply to project',
                        ),
                      ),
                    if (canCancel)
                      TextButton(
                        onPressed: onCancel,
                        child: Text(
                          'Stop',
                          style: GoogleFonts.outfit(color: context.uni.danger),
                        ),
                      ),
                    if (state.runId != null)
                      TextButton(
                        onPressed: () =>
                            showEvidenceDialog(context, runId: state.runId!),
                        child: Text(
                          'Evidence',
                          style: GoogleFonts.outfit(color: context.uni.teal),
                        ),
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _icon(
    BuildContext context, {
    required bool isError,
    required bool isWarning,
  }) {
    final color = isError
        ? context.uni.danger
        : isWarning
        ? context.uni.warning
        : context.uni.success;
    return Container(
      width: 28,
      height: 28,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        isError || isWarning ? '!' : '✓',
        style: TextStyle(
          color: color,
          fontWeight: FontWeight.w700,
          fontSize: 14,
        ),
      ),
    );
  }

  Widget _castDot(BuildContext context, CastRowState state) {
    Color c = context.uni.border;
    if (state == CastRowState.done) c = context.uni.teal;
    if (state == CastRowState.active) c = context.uni.accent;
    return Container(
      width: 8,
      height: 8,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: state == CastRowState.pending ? Colors.transparent : c,
        border: Border.all(color: c, width: 1.5),
      ),
    );
  }
}
