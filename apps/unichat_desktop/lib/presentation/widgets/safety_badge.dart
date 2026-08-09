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
      SafetyState.ready => context.uni.mutedStrong,
      SafetyState.readOnly => context.uni.teal,
      SafetyState.workingInIsolation => context.uni.accent,
      SafetyState.readyToApply => context.uni.warning,
      SafetyState.applied => context.uni.success,
      SafetyState.needsAttention => context.uni.danger,
      SafetyState.paused => context.uni.warning,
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
