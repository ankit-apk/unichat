import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../bloc/settings/settings_cubit.dart';
import 'settings_shared.dart';

class PipelineSection extends StatelessWidget {
  const PipelineSection({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<SettingsCubit, SettingsState>(
      builder: (context, state) {
        final s = state.settings;
        final cubit = context.read<SettingsCubit>();
        final agents = s.agents.where((a) => a.enabled).toList();
        final agentItems = agents.isEmpty
            ? [
                DropdownMenuItem(
                  value: s.editorAgentId,
                  child: Text(s.editorAgentId),
                ),
              ]
            : agents
                  .map(
                    (a) => DropdownMenuItem(
                      value: a.id,
                      child: Text('${a.name} (${a.id})'),
                    ),
                  )
                  .toList();

        return SettingsPanel(
          title: 'Pipeline',
          description: 'Default proposer and reviewer seats for new chats.',
          child: SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SettingsFieldLabel('Default proposer'),
                DropdownButtonFormField<String>(
                  // ignore: deprecated_member_use
                  value: agents.any((a) => a.id == s.editorAgentId)
                      ? s.editorAgentId
                      : (agents.isNotEmpty ? agents.first.id : s.editorAgentId),
                  items: agentItems,
                  onChanged: (v) {
                    if (v != null) cubit.patchPipeline(editorAgentId: v);
                  },
                ),
                const SizedBox(height: 16),
                const SettingsFieldLabel('Default reviewer'),
                DropdownButtonFormField<String>(
                  // ignore: deprecated_member_use
                  value: agents.any((a) => a.id == s.reviewerAgentId)
                      ? s.reviewerAgentId!
                      : (agents.isNotEmpty ? agents.first.id : s.editorAgentId),
                  items: agentItems,
                  onChanged: (v) {
                    if (v != null) cubit.patchPipeline(reviewerAgentId: v);
                  },
                ),
                const SizedBox(height: 16),
                const SettingsFieldLabel('Max revision rounds'),
                Row(
                  children: [
                    Expanded(
                      child: Slider(
                        value: s.maxRounds.clamp(1, 20).toDouble(),
                        min: 1,
                        max: 20,
                        divisions: 19,
                        label: '${s.maxRounds}',
                        onChanged: (v) =>
                            cubit.patchPipeline(maxRounds: v.round()),
                      ),
                    ),
                    SizedBox(
                      width: 36,
                      child: Text(
                        '${s.maxRounds}',
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ],
                ),
                const ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(Icons.verified_user_outlined),
                  title: Text('Concrete review is required for file changes'),
                  subtitle: Text(
                    'Ship carefully cannot skip review or the final stable-tree check.',
                  ),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Do not ask permissions'),
                  subtitle: const Text('Auto-approve tool prompts'),
                  value: s.autoApprovePermissions,
                  onChanged: (v) =>
                      cubit.patchPipeline(autoApprovePermissions: v),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Notification sounds'),
                  value: s.notificationSounds,
                  onChanged: (v) => cubit.patchPipeline(notificationSounds: v),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Clarify first when scope is ambiguous'),
                  value: s.clarifyFirst,
                  onChanged: (v) => cubit.patchPipeline(clarifyFirst: v),
                ),
                const ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(Icons.fact_check_outlined),
                  title: Text('Review after the proposer finishes'),
                  subtitle: Text(
                    'Read-only answers and plans offer the selected reviewer in the run card. File changes still require concrete review.',
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
