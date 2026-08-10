import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/theme/app_theme.dart';
import '../../../domain/entities/persona.dart';
import '../../../domain/entities/recipe_template.dart';
import '../../../domain/entities/workflow.dart';
import '../../../domain/usecases/recipe_cast_line.dart';
import '../../bloc/settings/settings_cubit.dart';
import 'settings_shared.dart';

/// Primary jobs shown in the step inspector.
const _primaryJobs = <WorkflowStepJob>[
  WorkflowStepJob.ask,
  WorkflowStepJob.plan,
  WorkflowStepJob.reviewPlan,
  WorkflowStepJob.edit,
  WorkflowStepJob.review,
  WorkflowStepJob.implement,
  WorkflowStepJob.custom,
];

class RecipesSection extends StatelessWidget {
  const RecipesSection({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<SettingsCubit, SettingsState>(
      builder: (context, state) {
        final cubit = context.read<SettingsCubit>();
        final theme = Theme.of(context);
        final pal = theme.extension<UniPalette>();
        final selected = state.selectedWorkflow;
        final safety = selected != null ? workflowSafetyError(selected) : null;

        return Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Team recipes', style: theme.textTheme.headlineSmall),
              const SizedBox(height: 4),
              Text(
                'Optional cast for one message. Read-only recipes answer or plan; '
                'code-changing recipes stay isolated, require concrete review, then you Apply.',
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: pal?.mutedStrong,
                ),
              ),
              const SizedBox(height: 12),
              // Templates
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final tpl in kRecipeTemplates) ...[
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ActionChip(
                          avatar: const Icon(Icons.auto_awesome, size: 16),
                          label: Text(tpl.name),
                          tooltip: tpl.description,
                          onPressed: state.personas.isEmpty
                              ? null
                              : () => cubit.addWorkflowFromTemplate(tpl),
                        ),
                      ),
                    ],
                    TextButton.icon(
                      onPressed: cubit.addBlankWorkflow,
                      icon: const Icon(Icons.add, size: 16),
                      label: const Text('Blank recipe'),
                    ),
                  ],
                ),
              ),
              if (state.personas.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    'Add personas first, then start from a template.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: pal?.warning,
                    ),
                  ),
                ),
              const SizedBox(height: 12),
              Expanded(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // Library
                    SizedBox(
                      width: 240,
                      child: SettingsCard(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Padding(
                              padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
                              child: Text(
                                'Library',
                                style: theme.textTheme.titleSmall,
                              ),
                            ),
                            Expanded(
                              child: state.workflows.isEmpty
                                  ? Center(
                                      child: Padding(
                                        padding: const EdgeInsets.all(12),
                                        child: Text(
                                          'No recipes yet.\nPick a template above.',
                                          textAlign: TextAlign.center,
                                          style: theme.textTheme.bodySmall,
                                        ),
                                      ),
                                    )
                                  : ListView.builder(
                                      itemCount: state.workflows.length,
                                      itemBuilder: (context, i) {
                                        final w = state.workflows[i];
                                        final sel =
                                            w.id == state.selectedWorkflowId;
                                        final err = workflowSafetyError(w);
                                        final cast = recipeCastLine(
                                          w,
                                          state.personas,
                                        );
                                        return ListTile(
                                          dense: true,
                                          selected: sel,
                                          selectedTileColor:
                                              pal?.accentSoft,
                                          title: Text(
                                            w.name,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                          subtitle: Text(
                                            cast,
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: theme.textTheme.bodySmall,
                                          ),
                                          trailing: err != null
                                              ? Icon(
                                                  Icons.warning_amber_rounded,
                                                  size: 18,
                                                  color: pal?.warning,
                                                )
                                              : null,
                                          onTap: () =>
                                              cubit.selectWorkflow(w.id),
                                          onLongPress: () =>
                                              _recipeMenu(context, cubit, w),
                                        );
                                      },
                                    ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    // Canvas + inspector
                    Expanded(
                      child: selected == null
                          ? SettingsCard(
                              child: Center(
                                child: Text(
                                  state.workflows.isEmpty
                                      ? 'Create a recipe from a template to open the editor.'
                                      : 'Select a recipe from the library.',
                                  style: theme.textTheme.bodyMedium,
                                ),
                              ),
                            )
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                SettingsCard(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.stretch,
                                    children: [
                                      Row(
                                        children: [
                                          Expanded(
                                            child: TextFormField(
                                              key: ValueKey(
                                                'name-${selected.id}',
                                              ),
                                              initialValue: selected.name,
                                              style: theme.textTheme.titleMedium,
                                              decoration: const InputDecoration(
                                                labelText: 'Recipe name',
                                                isDense: true,
                                              ),
                                              onChanged: (v) =>
                                                  cubit.updateWorkflow(
                                                selected.copyWith(name: v),
                                              ),
                                            ),
                                          ),
                                          IconButton(
                                            tooltip: 'Duplicate',
                                            onPressed: () => cubit
                                                .duplicateWorkflow(selected.id),
                                            icon: const Icon(Icons.copy, size: 18),
                                          ),
                                          IconButton(
                                            tooltip: 'Delete recipe',
                                            onPressed: () =>
                                                cubit.removeWorkflow(selected.id),
                                            icon: const Icon(
                                              Icons.delete_outline,
                                              size: 18,
                                            ),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 8),
                                      TextFormField(
                                        key: ValueKey('desc-${selected.id}'),
                                        initialValue:
                                            selected.description ?? '',
                                        decoration: const InputDecoration(
                                          labelText: 'Description',
                                          isDense: true,
                                        ),
                                        onChanged: (v) => cubit.updateWorkflow(
                                          selected.copyWith(description: v),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                if (safety != null) ...[
                                  const SizedBox(height: 8),
                                  Material(
                                    color: (pal?.warning ?? Colors.orange)
                                        .withValues(alpha: 0.12),
                                    borderRadius: BorderRadius.circular(8),
                                    child: Padding(
                                      padding: const EdgeInsets.all(10),
                                      child: Row(
                                        children: [
                                          Icon(
                                            Icons.warning_amber_rounded,
                                            color: pal?.warning,
                                          ),
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: Text(
                                              safety,
                                              style: theme.textTheme.bodySmall,
                                            ),
                                          ),
                                          TextButton(
                                            onPressed:
                                                cubit.addReviewAfterLastWrite,
                                            child: const Text('+ Add review'),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ],
                                const SizedBox(height: 10),
                                // Linear canvas
                                Expanded(
                                  flex: 3,
                                  child: SettingsCard(
                                    padding: const EdgeInsets.all(12),
                                    child: _RecipeCanvas(
                                      workflow: selected,
                                      personas: state.personas,
                                      selectedStepId: state.selectedStepId,
                                      onSelectStep: cubit.selectStep,
                                      onReorder: cubit.reorderSteps,
                                      onAddStep: () => cubit.addStep(),
                                      onInsertAfter: (i) =>
                                          cubit.addStep(afterIndex: i + 1),
                                      onRemoveStep: cubit.removeStep,
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 10),
                                // Step inspector
                                Expanded(
                                  flex: 2,
                                  child: SettingsCard(
                                    child: _StepInspector(
                                      workflow: selected,
                                      step: state.selectedStep,
                                      personas: state.personas,
                                      onChanged: cubit.updateStep,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  void _recipeMenu(
    BuildContext context,
    SettingsCubit cubit,
    WorkflowEntity w,
  ) {
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.copy),
              title: const Text('Duplicate'),
              onTap: () {
                Navigator.pop(ctx);
                cubit.duplicateWorkflow(w.id);
              },
            ),
            ListTile(
              leading: const Icon(Icons.delete_outline),
              title: const Text('Delete'),
              onTap: () {
                Navigator.pop(ctx);
                cubit.removeWorkflow(w.id);
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _RecipeCanvas extends StatelessWidget {
  const _RecipeCanvas({
    required this.workflow,
    required this.personas,
    required this.selectedStepId,
    required this.onSelectStep,
    required this.onReorder,
    required this.onAddStep,
    required this.onInsertAfter,
    required this.onRemoveStep,
  });

  final WorkflowEntity workflow;
  final List<PersonaEntity> personas;
  final String? selectedStepId;
  final ValueChanged<String?> onSelectStep;
  final void Function(int oldIndex, int newIndex) onReorder;
  final VoidCallback onAddStep;
  final void Function(int index) onInsertAfter;
  final ValueChanged<String> onRemoveStep;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pal = theme.extension<UniPalette>();
    final byId = {for (final p in personas) p.id: p};

    if (workflow.steps.isEmpty) {
      return Center(
        child: TextButton.icon(
          onPressed: onAddStep,
          icon: const Icon(Icons.add),
          label: const Text('Add first step'),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Text('Pipeline', style: theme.textTheme.titleSmall),
            const Spacer(),
            Text(
              'Drag to reorder · click to inspect',
              style: theme.textTheme.bodySmall?.copyWith(color: pal?.muted),
            ),
            const SizedBox(width: 8),
            TextButton.icon(
              onPressed: onAddStep,
              icon: const Icon(Icons.add, size: 16),
              label: const Text('Step'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Expanded(
          child: ReorderableListView.builder(
            scrollDirection: Axis.horizontal,
            buildDefaultDragHandles: false,
            itemCount: workflow.steps.length,
            onReorderItem: onReorder,
            proxyDecorator: (child, index, animation) {
              return Material(
                elevation: 6,
                borderRadius: BorderRadius.circular(12),
                child: child,
              );
            },
            itemBuilder: (context, index) {
              final step = workflow.steps[index];
              final persona = byId[step.personaId];
              final selected = step.id == selectedStepId;
              final write = isWriteCapableStepJob(step.job);
              final isReview = step.job == WorkflowStepJob.review;
              final borderColor = selected
                  ? (pal?.accent ?? theme.colorScheme.primary)
                  : write
                      ? (pal?.warning ?? Colors.orange).withValues(alpha: 0.5)
                      : isReview
                          ? (pal?.teal ?? Colors.teal).withValues(alpha: 0.5)
                          : (pal?.border ?? theme.dividerColor);

              return ReorderableDragStartListener(
                key: ValueKey(step.id),
                index: index,
                child: Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: Row(
                    children: [
                      InkWell(
                        onTap: () => onSelectStep(step.id),
                        borderRadius: BorderRadius.circular(12),
                        child: Container(
                          width: 168,
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: selected
                                ? (pal?.accentSoft ??
                                    theme.colorScheme.primaryContainer)
                                : (pal?.panelSoft ??
                                    theme.colorScheme.surfaceContainerHighest),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: borderColor,
                              width: selected ? 1.5 : 1,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  CircleAvatar(
                                    radius: 12,
                                    backgroundColor: personaColor(
                                      persona?.id ?? step.id,
                                      pal,
                                    ).withValues(alpha: 0.2),
                                    child: Text(
                                      initialOf(persona?.name ?? '?'),
                                      style: const TextStyle(fontSize: 11),
                                    ),
                                  ),
                                  const Spacer(),
                                  if (step.awaitApproval)
                                    Tooltip(
                                      message: 'Pauses for approval',
                                      child: Icon(
                                        Icons.pause_circle_outline,
                                        size: 16,
                                        color: pal?.warning,
                                      ),
                                    ),
                                  IconButton(
                                    visualDensity: VisualDensity.compact,
                                    padding: EdgeInsets.zero,
                                    constraints: const BoxConstraints(
                                      minWidth: 28,
                                      minHeight: 28,
                                    ),
                                    icon: const Icon(Icons.close, size: 14),
                                    onPressed: () => onRemoveStep(step.id),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Text(
                                step.displayLabel,
                                style: theme.textTheme.titleSmall,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                persona?.name ?? 'Unassigned',
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: pal?.mutedStrong,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              const Spacer(),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: write
                                      ? (pal?.warning ?? Colors.orange)
                                          .withValues(alpha: 0.15)
                                      : isReview
                                          ? (pal?.teal ?? Colors.teal)
                                              .withValues(alpha: 0.15)
                                          : (pal?.borderSoft ??
                                              theme.dividerColor),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  write
                                      ? 'write'
                                      : isReview
                                          ? 'review'
                                          : 'read',
                                  style: theme.textTheme.labelSmall,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      if (index < workflow.steps.length - 1)
                        Icon(
                          Icons.arrow_forward,
                          size: 18,
                          color: pal?.muted,
                        )
                      else ...[
                        const SizedBox(width: 4),
                        Icon(Icons.arrow_forward, size: 16, color: pal?.muted),
                        const SizedBox(width: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 8,
                          ),
                          decoration: BoxDecoration(
                            border: Border.all(
                              color: pal?.border ?? theme.dividerColor,
                            ),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            'Apply',
                            style: theme.textTheme.labelMedium,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _StepInspector extends StatelessWidget {
  const _StepInspector({
    required this.workflow,
    required this.step,
    required this.personas,
    required this.onChanged,
  });

  final WorkflowEntity workflow;
  final WorkflowStepEntity? step;
  final List<PersonaEntity> personas;
  final ValueChanged<WorkflowStepEntity> onChanged;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (step == null) {
      return Center(
        child: Text(
          'Select a step on the canvas to edit who does what.',
          style: theme.textTheme.bodyMedium,
        ),
      );
    }
    final s = step!;

    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Step inspector', style: theme.textTheme.titleSmall),
          const SizedBox(height: 12),
          const SettingsFieldLabel('Persona'),
          DropdownButtonFormField<String>(
            // ignore: deprecated_member_use
            value: personas.any((p) => p.id == s.personaId)
                ? s.personaId
                : (personas.isNotEmpty ? personas.first.id : s.personaId),
            items: personas.isEmpty
                ? [
                    DropdownMenuItem(
                      value: s.personaId,
                      child: const Text('No personas'),
                    ),
                  ]
                : personas
                    .map(
                      (p) => DropdownMenuItem(
                        value: p.id,
                        child: Text(
                          '${p.name} · ${p.agentId}'
                          '${p.isReadOnly ? ' · RO' : ''}',
                        ),
                      ),
                    )
                    .toList(),
            onChanged: personas.isEmpty
                ? null
                : (v) {
                    if (v == null) return;
                    final p = personas.firstWhere((x) => x.id == v);
                    onChanged(
                      s.copyWith(personaId: p.id, agentId: p.agentId),
                    );
                  },
          ),
          const SizedBox(height: 12),
          const SettingsFieldLabel('Job'),
          DropdownButtonFormField<WorkflowStepJob>(
            // ignore: deprecated_member_use
            value: s.job,
            items: _primaryJobs
                .map(
                  (j) => DropdownMenuItem(
                    value: j,
                    child: Text(workflowJobLabelFor(j)),
                  ),
                )
                .toList(),
            onChanged: (v) {
              if (v == null) return;
              onChanged(
                s.copyWith(
                  job: v,
                  label: workflowJobLabelFor(v),
                ),
              );
            },
          ),
          const SizedBox(height: 12),
          const SettingsFieldLabel('Label'),
          TextFormField(
            key: ValueKey('label-${s.id}'),
            initialValue: s.label ?? '',
            decoration: const InputDecoration(
              isDense: true,
              hintText: 'Optional display label',
            ),
            onChanged: (v) => onChanged(s.copyWith(label: v)),
          ),
          const SizedBox(height: 12),
          const SettingsFieldLabel('Instructions'),
          TextFormField(
            key: ValueKey('instr-${s.id}'),
            initialValue: s.instructions ?? '',
            minLines: 2,
            maxLines: 4,
            decoration: const InputDecoration(
              hintText: 'Extra step instructions…',
            ),
            onChanged: (v) => onChanged(s.copyWith(instructions: v)),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Pause for approval'),
            subtitle: const Text('Human gate before the next step'),
            value: s.awaitApproval,
            onChanged: (v) => onChanged(s.copyWith(awaitApproval: v)),
          ),
        ],
      ),
    );
  }
}
