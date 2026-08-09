import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/safety_state.dart';

/// Centered safety line under composer (web `.safety-state`).
class SafetyBadge extends StatelessWidget {
  const SafetyBadge({super.key, required this.state});

  final SafetyState state;

  @override
  Widget build(BuildContext context) {
    final color = switch (state) {
      SafetyState.ready => UniColors.mutedStrong,
      SafetyState.readOnly => UniColors.teal,
      SafetyState.workingInIsolation => UniColors.accent,
      SafetyState.readyToApply => UniColors.warning,
      SafetyState.applied => UniColors.success,
      SafetyState.needsAttention => UniColors.danger,
      SafetyState.paused => UniColors.warning,
    };

    return Text(
      state.label,
      textAlign: TextAlign.center,
      style: GoogleFonts.outfit(
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: color,
        letterSpacing: 0.01,
      ),
    );
  }
}
