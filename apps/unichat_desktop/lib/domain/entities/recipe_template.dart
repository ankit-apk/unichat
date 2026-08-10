import '../../core/utils/local_id.dart';
import 'persona.dart';
import 'workflow.dart';

/// Prefer RW vs RO persona when instantiating a template step.
enum RecipePreferAccess {
  readWrite,
  readOnly,
  any,
}

/// One step in a D034 recipe template (before personas are bound).
class RecipeTemplateStep {
  const RecipeTemplateStep({
    required this.job,
    required this.label,
    this.instructions,
    this.awaitApproval = false,
    this.preferAccess = RecipePreferAccess.any,
  });

  final WorkflowStepJob job;
  final String label;
  final String? instructions;
  final bool awaitApproval;
  final RecipePreferAccess preferAccess;
}

/// D034 template — UI + seed source of truth (mirrors server `RECIPE_TEMPLATES`).
class RecipeTemplate {
  const RecipeTemplate({
    required this.id,
    required this.name,
    required this.description,
    required this.steps,
  });

  final String id;
  final String name;
  final String description;
  final List<RecipeTemplateStep> steps;
}

/// Initial template set (D034).
const kRecipeTemplates = <RecipeTemplate>[
  RecipeTemplate(
    id: 'careful_change',
    name: 'Careful change',
    description: 'Change code in isolation, then concrete review before Apply.',
    steps: [
      RecipeTemplateStep(
        job: WorkflowStepJob.edit,
        label: 'Change code',
        instructions:
            'Implement the user request with a focused, reviewable diff.',
        preferAccess: RecipePreferAccess.readWrite,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.review,
        label: 'Review code',
        instructions: 'Review the concrete isolation tree and patch bundle.',
        preferAccess: RecipePreferAccess.readOnly,
      ),
    ],
  ),
  RecipeTemplate(
    id: 'plan_critique',
    name: 'Plan and critique',
    description: 'Draft a plan and tickets, then a second agent critiques the plan.',
    steps: [
      RecipeTemplateStep(
        job: WorkflowStepJob.plan,
        label: 'Create a plan',
        instructions: 'Produce goals, risks, and tickets. Do not edit code.',
        preferAccess: RecipePreferAccess.readOnly,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.reviewPlan,
        label: 'Review plan',
        instructions: 'Challenge scope, risks, and weak acceptance criteria.',
        preferAccess: RecipePreferAccess.readOnly,
      ),
    ],
  ),
  RecipeTemplate(
    id: 'implement_careful',
    name: 'Implement ticket carefully',
    description: 'Implement the next ticket, then concrete review.',
    steps: [
      RecipeTemplateStep(
        job: WorkflowStepJob.implement,
        label: 'Implement ticket',
        instructions: 'Implement the active or next ticket in isolation.',
        preferAccess: RecipePreferAccess.readWrite,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.review,
        label: 'Review code',
        instructions: 'Review the concrete patch against ticket acceptance.',
        preferAccess: RecipePreferAccess.readOnly,
      ),
    ],
  ),
  RecipeTemplate(
    id: 'dual_review',
    name: 'Dual review',
    description:
        'Change code, then two independent concrete reviews (pause after the first).',
    steps: [
      RecipeTemplateStep(
        job: WorkflowStepJob.edit,
        label: 'Change code',
        instructions: 'Implement with a focused, reviewable diff.',
        preferAccess: RecipePreferAccess.readWrite,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.review,
        label: 'First review',
        instructions: 'Strict concrete review — bugs, security, tests.',
        preferAccess: RecipePreferAccess.readOnly,
        awaitApproval: true,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.review,
        label: 'Second review',
        instructions:
            'Independent second pass on the same tree. Residual risk and ship readiness.',
        preferAccess: RecipePreferAccess.readOnly,
      ),
    ],
  ),
  RecipeTemplate(
    id: 'plan_approve_build',
    name: 'Plan, approve, then build',
    description:
        'Plan → critique → pause for you → change code → concrete review.',
    steps: [
      RecipeTemplateStep(
        job: WorkflowStepJob.plan,
        label: 'Create a plan',
        instructions: 'Break the request into tickets with acceptance criteria.',
        preferAccess: RecipePreferAccess.readOnly,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.reviewPlan,
        label: 'Review plan',
        instructions: 'Critique the plan before any code changes.',
        preferAccess: RecipePreferAccess.readOnly,
        awaitApproval: true,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.edit,
        label: 'Change code',
        instructions: 'Implement according to the approved plan.',
        preferAccess: RecipePreferAccess.readWrite,
      ),
      RecipeTemplateStep(
        job: WorkflowStepJob.review,
        label: 'Review code',
        instructions: 'Review the concrete patch against the plan.',
        preferAccess: RecipePreferAccess.readOnly,
      ),
    ],
  ),
];

PersonaEntity? pickPersonaForTemplate(
  List<PersonaEntity> pool,
  RecipePreferAccess prefer,
  Set<String> used,
) {
  bool matches(PersonaEntity p) {
    switch (prefer) {
      case RecipePreferAccess.readOnly:
        return p.access == PersonaAccess.readOnly;
      case RecipePreferAccess.readWrite:
        return p.access == PersonaAccess.readWrite;
      case RecipePreferAccess.any:
        return true;
    }
  }

  for (final p in pool) {
    if (!used.contains(p.id) && matches(p)) return p;
  }
  for (final p in pool) {
    if (!used.contains(p.id)) return p;
  }
  return pool.isEmpty ? null : pool.first;
}

/// Instantiate a D034 template into a [WorkflowEntity] with personas bound.
WorkflowEntity instantiateRecipeTemplate(
  RecipeTemplate tpl, {
  required List<PersonaEntity> personas,
  String? fallbackAgentId,
}) {
  final used = <String>{};
  final agentFallback = fallbackAgentId ?? 'grok';
  final steps = <WorkflowStepEntity>[];
  for (final ts in tpl.steps) {
    final p = pickPersonaForTemplate(personas, ts.preferAccess, used);
    if (p != null) used.add(p.id);
    steps.add(
      WorkflowStepEntity(
        id: newLocalId('s'),
        personaId: p?.id ?? '',
        agentId: p?.agentId ?? agentFallback,
        job: ts.job,
        label: ts.label,
        instructions: ts.instructions,
        awaitApproval: ts.awaitApproval,
      ),
    );
  }
  return WorkflowEntity(
    id: newLocalId('wf'),
    name: tpl.name,
    description: tpl.description,
    steps: steps,
    createdAt: DateTime.now(),
    updatedAt: DateTime.now(),
  );
}
