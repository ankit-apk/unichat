import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/theme/app_theme.dart';
import '../../../domain/entities/agent_profile.dart';
import '../../../domain/entities/persona.dart';
import '../../bloc/settings/settings_cubit.dart';
import 'settings_shared.dart';

class PersonasSection extends StatelessWidget {
  const PersonasSection({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<SettingsCubit, SettingsState>(
      builder: (context, state) {
        final cubit = context.read<SettingsCubit>();
        final personas = state.personas;
        final agents = state.settings.agents;
        final expanded = state.expandedPersonaId;

        return SettingsPanel(
          title: 'Personas',
          description:
              'Named specialists over a CLI. Personality only — isolation and Apply still gate safety. Use them in Team recipes.',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (personas.isEmpty)
                SettingsCard(
                  child: Text(
                    'No personas yet. Add specialists, then build a team recipe from a template.',
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                )
              else
                LayoutBuilder(
                  builder: (context, constraints) {
                    final maxW = constraints.maxWidth;
                    final cardW = maxW >= 960
                        ? (maxW - 24) / 3
                        : maxW >= 600
                            ? (maxW - 12) / 2
                            : maxW;
                    return Wrap(
                      spacing: 12,
                      runSpacing: 12,
                      children: [
                        for (final p in personas)
                          SizedBox(
                            width: cardW,
                            child: _PersonaCard(
                              persona: p,
                              agents: agents,
                              expanded: expanded == p.id,
                              onToggle: () =>
                                  cubit.togglePersonaExpanded(p.id),
                              onChanged: cubit.updatePersona,
                              onDelete: () => cubit.removePersona(p.id),
                            ),
                          ),
                      ],
                    );
                  },
                ),
              const SizedBox(height: 16),
              Align(
                alignment: Alignment.centerLeft,
                child: FilledButton.tonalIcon(
                  onPressed: cubit.addPersona,
                  icon: const Icon(Icons.person_add_alt_1, size: 18),
                  label: const Text('Add persona'),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _PersonaCard extends StatelessWidget {
  const _PersonaCard({
    required this.persona,
    required this.agents,
    required this.expanded,
    required this.onToggle,
    required this.onChanged,
    required this.onDelete,
  });

  final PersonaEntity persona;
  final List<AgentProfileEntity> agents;
  final bool expanded;
  final VoidCallback onToggle;
  final ValueChanged<PersonaEntity> onChanged;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pal = theme.extension<UniPalette>();
    final color = personaColor(
      persona.id.isNotEmpty ? persona.id : persona.name,
      pal,
    );
    final agentName = agents
            .where((a) => a.id == persona.agentId)
            .map((a) => a.name)
            .firstOrNull ??
        persona.agentId;
    final accessLabel =
        persona.isReadOnly ? 'Read-only' : 'Can edit (isolated)';

    return Material(
      color: pal?.panel ?? theme.colorScheme.surface,
      borderRadius: BorderRadius.circular(UniPalette.radiusLg),
      child: InkWell(
        onTap: expanded ? null : onToggle,
        borderRadius: BorderRadius.circular(UniPalette.radiusLg),
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(UniPalette.radiusLg),
            border: Border.all(
              color: expanded
                  ? (pal?.accent ?? theme.colorScheme.primary)
                  : (pal?.border ?? theme.dividerColor),
              width: expanded ? 1.5 : 1,
            ),
          ),
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  CircleAvatar(
                    radius: 18,
                    backgroundColor: color.withValues(alpha: 0.18),
                    foregroundColor: color,
                    child: Text(
                      initialOf(persona.name),
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: expanded
                        ? TextFormField(
                            initialValue: persona.name,
                            style: theme.textTheme.titleMedium,
                            decoration: const InputDecoration(
                              isDense: true,
                              border: InputBorder.none,
                              contentPadding: EdgeInsets.zero,
                              hintText: 'Persona name',
                            ),
                            onChanged: (v) =>
                                onChanged(persona.copyWith(name: v)),
                          )
                        : Text(
                            persona.name,
                            style: theme.textTheme.titleMedium,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                  ),
                  IconButton(
                    tooltip: 'Delete',
                    icon: const Icon(Icons.delete_outline, size: 18),
                    onPressed: onDelete,
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                '$agentName · $accessLabel',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: pal?.mutedStrong,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              if (expanded) ...[
                const SizedBox(height: 12),
                const SettingsFieldLabel('CLI'),
                DropdownButtonFormField<String>(
                  // ignore: deprecated_member_use
                  value: agents.any((a) => a.id == persona.agentId)
                      ? persona.agentId
                      : (agents.isNotEmpty
                          ? agents.first.id
                          : persona.agentId),
                  items: (agents.isEmpty
                      ? [
                          DropdownMenuItem(
                            value: persona.agentId,
                            child: Text(persona.agentId),
                          ),
                        ]
                      : agents
                          .map(
                            (a) => DropdownMenuItem(
                              value: a.id,
                              child: Text('${a.name} (${a.id})'),
                            ),
                          )
                          .toList()),
                  onChanged: (v) {
                    if (v != null) onChanged(persona.copyWith(agentId: v));
                  },
                ),
                const SizedBox(height: 12),
                const SettingsFieldLabel('Access'),
                SegmentedButton<PersonaAccess>(
                  segments: const [
                    ButtonSegment(
                      value: PersonaAccess.readWrite,
                      label: Text('Can edit'),
                      icon: Icon(Icons.edit_outlined, size: 16),
                    ),
                    ButtonSegment(
                      value: PersonaAccess.readOnly,
                      label: Text('Read-only'),
                      icon: Icon(Icons.visibility_outlined, size: 16),
                    ),
                  ],
                  selected: {persona.access},
                  onSelectionChanged: (set) {
                    onChanged(persona.copyWith(access: set.first));
                  },
                ),
                const SizedBox(height: 12),
                const SettingsFieldLabel('Personality (system prompt)'),
                TextFormField(
                  initialValue: persona.systemPrompt,
                  minLines: 3,
                  maxLines: 6,
                  decoration: const InputDecoration(
                    hintText: 'Optional system / persona instructions…',
                    alignLabelWithHint: true,
                  ),
                  onChanged: (v) =>
                      onChanged(persona.copyWith(systemPrompt: v)),
                ),
                const SizedBox(height: 6),
                Text(
                  'Prompt-layer only — not a security boundary.',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: pal?.muted,
                  ),
                ),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: onToggle,
                    child: const Text('Done'),
                  ),
                ),
              ] else ...[
                if (persona.systemPrompt.trim().isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(
                    persona.systemPrompt,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: pal?.muted,
                    ),
                  ),
                ],
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: onToggle,
                    child: const Text('Edit'),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
