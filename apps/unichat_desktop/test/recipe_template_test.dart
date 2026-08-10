import 'package:flutter_test/flutter_test.dart';
import 'package:unichat_desktop/domain/entities/persona.dart';
import 'package:unichat_desktop/domain/entities/recipe_template.dart';
import 'package:unichat_desktop/domain/entities/workflow.dart';

void main() {
  test('careful_change instantiates with review after write', () {
    final personas = [
      const PersonaEntity(
        id: 'p1',
        name: 'Editor',
        agentId: 'grok',
        systemPrompt: '',
        access: PersonaAccess.readWrite,
      ),
      const PersonaEntity(
        id: 'p2',
        name: 'Reviewer',
        agentId: 'codex',
        systemPrompt: '',
        access: PersonaAccess.readOnly,
      ),
    ];
    final tpl = kRecipeTemplates.firstWhere((t) => t.id == 'careful_change');
    final wf = instantiateRecipeTemplate(tpl, personas: personas);
    expect(wf.steps.length, 2);
    expect(wf.steps[0].job, WorkflowStepJob.edit);
    expect(wf.steps[1].job, WorkflowStepJob.review);
    expect(workflowSafetyError(wf), isNull);
  });

  test('write without review fails safety', () {
    final wf = WorkflowEntity(
      id: 'w',
      name: 'Bad',
      steps: [
        const WorkflowStepEntity(
          id: 's1',
          personaId: 'p1',
          agentId: 'grok',
          job: WorkflowStepJob.edit,
        ),
      ],
    );
    expect(workflowSafetyError(wf), isNotNull);
  });
}
