import 'package:flutter/material.dart';

import '../../domain/entities/safety_state.dart';

class SafetyBadge extends StatelessWidget {
  const SafetyBadge({super.key, required this.state});

  final SafetyState state;

  Color _color(ColorScheme scheme) => switch (state) {
        SafetyState.ready => scheme.secondary,
        SafetyState.readOnly => scheme.onSurface.withValues(alpha: 0.6),
        SafetyState.workingInIsolation => const Color(0xFFFBBF24),
        SafetyState.readyToApply => scheme.primary,
        SafetyState.applied => const Color(0xFF34D399),
        SafetyState.needsAttention => const Color(0xFFF87171),
        SafetyState.paused => const Color(0xFFA78BFA),
      };

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final color = _color(theme.colorScheme);
    return Semantics(
      liveRegion: true,
      label: 'Safety: ${state.label}',
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 8),
          Text(
            state.label,
            style: theme.textTheme.labelMedium?.copyWith(color: color),
          ),
        ],
      ),
    );
  }
}
