import 'package:flutter/material.dart';

import '../../domain/entities/cast_row.dart';
import '../../domain/entities/run.dart';
import '../bloc/run/run_cubit.dart';

class RunSummaryCard extends StatelessWidget {
  const RunSummaryCard({
    super.key,
    required this.state,
    this.onApply,
    this.onCancel,
  });

  final RunUiState state;
  final VoidCallback? onApply;
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    if (state.runId == null && state.phase == RunState.created) {
      return const SizedBox.shrink();
    }

    final theme = Theme.of(context);
    return Card(
      margin: const EdgeInsets.fromLTRB(16, 8, 16, 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.bolt_outlined,
                  size: 18,
                  color: theme.colorScheme.primary,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    state.stageLabel ?? state.phase.name,
                    style: theme.textTheme.titleSmall,
                  ),
                ),
                if (state.changeCount > 0)
                  Text(
                    '${state.changeCount} change${state.changeCount == 1 ? '' : 's'}',
                    style: theme.textTheme.labelMedium?.copyWith(
                      color: theme.colorScheme.secondary,
                    ),
                  ),
              ],
            ),
            if (state.castRows.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                'Cast',
                style: theme.textTheme.labelSmall?.copyWith(
                  color: theme.colorScheme.onSurface.withValues(alpha: 0.5),
                ),
              ),
              const SizedBox(height: 6),
              ...state.castRows.map(
                (row) => Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Row(
                    children: [
                      Icon(
                        switch (row.state) {
                          CastRowState.done => Icons.check_circle_outline,
                          CastRowState.active => Icons.timelapse,
                          CastRowState.pending => Icons.radio_button_unchecked,
                        },
                        size: 14,
                        color: theme.colorScheme.secondary,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(row.label, style: theme.textTheme.bodySmall),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            if (state.error != null) ...[
              const SizedBox(height: 8),
              Text(
                state.error!,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: const Color(0xFFF87171),
                ),
              ),
            ],
            if (state.canApply || state.isActive) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  if (state.canApply)
                    FilledButton(
                      onPressed: state.applying ? null : onApply,
                      child: Text(state.applying ? 'Applying…' : 'Apply'),
                    ),
                  if (state.canApply) const SizedBox(width: 8),
                  if (state.isActive || state.canApply)
                    OutlinedButton(
                      onPressed: onCancel,
                      child: const Text('Cancel'),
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
