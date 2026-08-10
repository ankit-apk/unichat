import 'package:flutter/material.dart';

import 'settings_shared.dart';

class WorkspaceSection extends StatelessWidget {
  const WorkspaceSection({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SettingsPanel(
      title: 'Workspace',
      description: 'Isolation and safety defaults (control plane).',
      child: SettingsCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _bullet(
              theme,
              'Each run uses an isolated copy (never live until Apply).',
            ),
            _bullet(
              theme,
              'Reviewer sessions are filesystem read-only.',
            ),
            _bullet(
              theme,
              'OS sandbox confines agent/test writes when available.',
            ),
            _bullet(
              theme,
              'Data lives under UNICHAT_DATA (default ~/.unichat).',
            ),
            const SizedBox(height: 12),
            Text(
              'Default project folder is under General. The active project is chosen in the chat sidebar.',
              style: theme.textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }

  Widget _bullet(ThemeData theme, String text) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('•  '),
          Expanded(child: Text(text, style: theme.textTheme.bodyMedium)),
        ],
      ),
    );
  }
}
