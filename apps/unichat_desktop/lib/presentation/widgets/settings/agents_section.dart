import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../bloc/settings/settings_cubit.dart';
import 'settings_shared.dart';

class AgentsSection extends StatelessWidget {
  const AgentsSection({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<SettingsCubit, SettingsState>(
      builder: (context, state) {
        final agents = state.settings.agents;
        return SettingsPanel(
          title: 'Connected agents',
          description:
              'ACP CLIs UniChat can spawn. Profiles are managed by the server; enable roles are shown read-only here.',
          child: agents.isEmpty
              ? SettingsCard(
                  child: Text(
                    'No agents returned from the server. Restart UniChat if this persists.',
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                )
              : Column(
                  children: [
                    for (final a in agents) ...[
                      SettingsCard(
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(
                              a.enabled
                                  ? Icons.smart_toy_outlined
                                  : Icons.smart_toy,
                              size: 28,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Text(
                                        a.name,
                                        style: Theme.of(
                                          context,
                                        ).textTheme.titleMedium,
                                      ),
                                      const SizedBox(width: 8),
                                      if (a.isBuiltin)
                                        const Chip(
                                          label: Text('builtin'),
                                          visualDensity: VisualDensity.compact,
                                          labelPadding: EdgeInsets.symmetric(
                                            horizontal: 4,
                                          ),
                                        ),
                                      if (!a.enabled)
                                        const Chip(
                                          label: Text('disabled'),
                                          visualDensity: VisualDensity.compact,
                                        ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    '${a.command}${a.args.isNotEmpty ? ' ${a.args.join(' ')}' : ''}',
                                    style: Theme.of(context).textTheme.bodySmall
                                        ?.copyWith(fontFamily: 'monospace'),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'Roles: ${a.rolesAllowed.join(', ')} · id: ${a.id}',
                                    style: Theme.of(
                                      context,
                                    ).textTheme.bodySmall,
                                  ),
                                  const SizedBox(height: 8),
                                  Row(
                                    children: [
                                      OutlinedButton.icon(
                                        onPressed: state.loading
                                            ? null
                                            : () => context
                                                  .read<SettingsCubit>()
                                                  .refreshAgentModels(a.id),
                                        icon: const Icon(
                                          Icons.refresh,
                                          size: 16,
                                        ),
                                        label: const Text('Load models'),
                                      ),
                                      const SizedBox(width: 10),
                                      Text(
                                        a.models.isEmpty
                                            ? 'Using profile default'
                                            : '${a.models.length} model(s) available',
                                        style: Theme.of(
                                          context,
                                        ).textTheme.bodySmall,
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],
                  ],
                ),
        );
      },
    );
  }
}
