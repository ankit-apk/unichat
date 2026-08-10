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
          description: 'Editor ⇄ reviewer slots and safety defaults.',
          child: SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SettingsFieldLabel('Editor (primary)'),
                DropdownButtonFormField<String>(
                  // ignore: deprecated_member_use
                  value: agents.any((a) => a.id == s.editorAgentId)
                      ? s.editorAgentId
                      : (agents.isNotEmpty
                          ? agents.first.id
                          : s.editorAgentId),
                  items: agentItems,
                  onChanged: (v) {
                    if (v != null) cubit.patchPipeline(editorAgentId: v);
                  },
                ),
                const SizedBox(height: 16),
                const SettingsFieldLabel('Reviewer'),
                DropdownButtonFormField<String?>(
                  // ignore: deprecated_member_use
                  value: s.reviewerAgentId,
                  items: [
                    const DropdownMenuItem<String?>(
                      value: null,
                      child: Text('None — skip review'),
                    ),
                    ...agents.map(
                      (a) => DropdownMenuItem<String?>(
                        value: a.id,
                        child: Text('${a.name} (${a.id})'),
                      ),
                    ),
                  ],
                  onChanged: (v) {
                    if (v == null) {
                      cubit.patchPipeline(clearReviewer: true);
                    } else {
                      cubit.patchPipeline(reviewerAgentId: v);
                    }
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
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Skip second-agent review on Execute'),
                  subtitle: const Text('Advanced — less safe'),
                  value: s.skipReviewDefault,
                  onChanged: (v) =>
                      cubit.patchPipeline(skipReviewDefault: v),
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
                  onChanged: (v) =>
                      cubit.patchPipeline(notificationSounds: v),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Clarify first when scope is ambiguous'),
                  value: s.clarifyFirst,
                  onChanged: (v) => cubit.patchPipeline(clarifyFirst: v),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Review plan with second agent'),
                  value: s.reviewPlanWithSecondAgent,
                  onChanged: (v) =>
                      cubit.patchPipeline(reviewPlanWithSecondAgent: v),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
