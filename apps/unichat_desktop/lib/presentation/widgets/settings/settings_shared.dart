import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';

/// Section intro + content padding used across settings panels.
class SettingsPanel extends StatelessWidget {
  const SettingsPanel({
    super.key,
    required this.title,
    required this.description,
    required this.child,
  });

  final String title;
  final String description;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pal = theme.extension<UniPalette>();
    return ListView(
      padding: const EdgeInsets.fromLTRB(28, 20, 28, 40),
      children: [
        Text(title, style: theme.textTheme.headlineSmall),
        const SizedBox(height: 6),
        Text(
          description,
          style: theme.textTheme.bodyMedium?.copyWith(
            color: pal?.mutedStrong ?? theme.colorScheme.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: 20),
        child,
      ],
    );
  }
}

class SettingsCard extends StatelessWidget {
  const SettingsCard({super.key, required this.child, this.padding});

  final Widget child;
  final EdgeInsetsGeometry? padding;

  @override
  Widget build(BuildContext context) {
    final pal = Theme.of(context).extension<UniPalette>();
    // Material (not DecoratedBox) so ListTile ink/selected backgrounds paint correctly.
    return Material(
      color: pal?.panel ?? Theme.of(context).colorScheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(UniPalette.radiusLg),
        side: BorderSide(
          color: pal?.border ?? Theme.of(context).dividerColor,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: padding ?? const EdgeInsets.all(16),
        child: child,
      ),
    );
  }
}

class SettingsFieldLabel extends StatelessWidget {
  const SettingsFieldLabel(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        text,
        style: Theme.of(context).textTheme.labelLarge,
      ),
    );
  }
}

/// Stable color from a string (persona / agent avatars).
Color personaColor(String seed, UniPalette? pal) {
  final colors = <Color>[
    pal?.accent ?? const Color(0xFF3668A1),
    pal?.teal ?? const Color(0xFF1B7C83),
    pal?.success ?? const Color(0xFF1A7F37),
    pal?.warning ?? const Color(0xFF9A6700),
    const Color(0xFF8250DF),
    const Color(0xFFCF222E),
  ];
  var h = 0;
  for (final c in seed.codeUnits) {
    h = (h * 31 + c) & 0x7fffffff;
  }
  return colors[h % colors.length];
}

String initialOf(String name) {
  final t = name.trim();
  if (t.isEmpty) return '?';
  return t.characters.first.toUpperCase();
}
