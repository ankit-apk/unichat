import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/cast_row.dart';
import '../bloc/run/run_cubit.dart';

/// Web `#live-stage` — only while a run is live.
class LiveStageBar extends StatelessWidget {
  const LiveStageBar({super.key, required this.state});

  final RunUiState state;

  @override
  Widget build(BuildContext context) {
    if (!state.isActive && !state.applying) return const SizedBox.shrink();
    final uni = context.uni;
    final isError = state.error != null ||
        state.phase.name.contains('fail') ||
        state.phase.name.contains('quarantine');
    final dot = isError
        ? uni.danger
        : state.isActive
            ? uni.accent
            : uni.success;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      decoration: BoxDecoration(
        color: uni.panelSoft,
        border: Border(bottom: BorderSide(color: uni.border)),
      ),
      child: Row(
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: dot,
            ),
          ),
          const SizedBox(width: 8),
          Text(
            state.stageLabel ?? 'Working',
            style: GoogleFonts.outfit(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: uni.textSoft,
            ),
          ),
          if (state.castRows.isNotEmpty) ...[
            const SizedBox(width: 16),
            Expanded(
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final row in state.castRows)
                      Padding(
                        padding: const EdgeInsets.only(right: 10),
                        child: Text(
                          row.label,
                          style: GoogleFonts.outfit(
                            fontSize: 11,
                            fontWeight: row.state == CastRowState.active
                                ? FontWeight.w600
                                : FontWeight.w400,
                            color: row.state == CastRowState.pending
                                ? uni.muted
                                : uni.textSoft,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
