import '../entities/persona.dart';
import '../entities/workflow.dart';

/// One-line cast for composer / cards: "David (change code) → Lucy (review code)".
///
/// Mirrors `recipeCastLine` in `src/orchestrator/personas.ts`.
String recipeCastLine(
  WorkflowEntity workflow,
  List<PersonaEntity> personas,
) {
  final byId = {for (final p in personas) p.id: p};
  final parts = workflow.steps.map((s) {
    final name = byId[s.personaId]?.name ?? 'Agent';
    final job = (s.label ?? workflowJobLabelFor(s.job)).toLowerCase();
    return '$name ($job)';
  });
  return parts.join(' → ');
}

/// Callable use-case wrapper around [recipeCastLine].
class RecipeCastLine {
  const RecipeCastLine();

  String call(WorkflowEntity workflow, List<PersonaEntity> personas) =>
      recipeCastLine(workflow, personas);
}
