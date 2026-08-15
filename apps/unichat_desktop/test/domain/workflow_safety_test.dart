import 'package:flutter_test/flutter_test.dart';
import 'package:unichat_desktop/domain/domain.dart';

void main() {
  group('isWriteCapableJob', () {
    test('edit/implement/custom are write-capable', () {
      expect(isWriteCapableJob('edit'), isTrue);
      expect(isWriteCapableJob('implement'), isTrue);
      expect(isWriteCapableJob('custom'), isTrue);
    });

    test('ask/plan/review are not', () {
      expect(isWriteCapableJob('ask'), isFalse);
      expect(isWriteCapableJob('plan'), isFalse);
      expect(isWriteCapableJob('review'), isFalse);
      expect(isWriteCapableJob('review_plan'), isFalse);
    });
  });

  group('workflowSafetyError', () {
    test('RO recipe is safe', () {
      final wf = WorkflowEntity(
        id: 'w1',
        name: 'Plan and critique',
        steps: const [
          WorkflowStepEntity(
            id: 's1',
            personaId: 'p1',
            agentId: 'grok',
            job: WorkflowStepJob.plan,
          ),
          WorkflowStepEntity(
            id: 's2',
            personaId: 'p2',
            agentId: 'codex',
            job: WorkflowStepJob.reviewPlan,
          ),
        ],
      );
      expect(workflowSafetyError(wf), isNull);
    });

    test('write without trailing review fails', () {
      final wf = WorkflowEntity(
        id: 'w2',
        name: 'Unsafe edit',
        steps: const [
          WorkflowStepEntity(
            id: 's1',
            personaId: 'p1',
            agentId: 'grok',
            job: WorkflowStepJob.edit,
          ),
        ],
      );
      expect(workflowSafetyError(wf), isNotNull);
      expect(workflowSafetyError(wf), contains('Unsafe edit'));
    });

    test('write then review is safe', () {
      final wf = WorkflowEntity(
        id: 'w3',
        name: 'Careful change',
        steps: const [
          WorkflowStepEntity(
            id: 's1',
            personaId: 'p1',
            agentId: 'grok',
            job: WorkflowStepJob.edit,
            label: 'Change code',
          ),
          WorkflowStepEntity(
            id: 's2',
            personaId: 'p2',
            agentId: 'codex',
            job: WorkflowStepJob.review,
            label: 'Review code',
          ),
        ],
      );
      expect(workflowSafetyError(wf), isNull);
    });

    test('review before write only is unsafe', () {
      final wf = WorkflowEntity(
        id: 'w4',
        name: 'Backwards',
        steps: const [
          WorkflowStepEntity(
            id: 's1',
            personaId: 'p2',
            agentId: 'codex',
            job: WorkflowStepJob.review,
          ),
          WorkflowStepEntity(
            id: 's2',
            personaId: 'p1',
            agentId: 'grok',
            job: WorkflowStepJob.edit,
          ),
        ],
      );
      expect(workflowSafetyError(wf), isNotNull);
    });
  });

  group('recipeCastLine', () {
    test('joins persona names and jobs', () {
      final wf = WorkflowEntity(
        id: 'w',
        name: 'Careful change',
        steps: const [
          WorkflowStepEntity(
            id: 's1',
            personaId: 'persona_david',
            agentId: 'grok',
            job: WorkflowStepJob.edit,
            label: 'Change code',
          ),
          WorkflowStepEntity(
            id: 's2',
            personaId: 'persona_lucy',
            agentId: 'codex',
            job: WorkflowStepJob.review,
            label: 'Review code',
          ),
        ],
      );
      const personas = [
        PersonaEntity(
          id: 'persona_david',
          name: 'David',
          agentId: 'grok',
          systemPrompt: 'x',
        ),
        PersonaEntity(
          id: 'persona_lucy',
          name: 'Lucy',
          agentId: 'codex',
          systemPrompt: 'y',
          access: PersonaAccess.readOnly,
        ),
      ];
      expect(
        recipeCastLine(wf, personas),
        'David (change code) → Lucy (review code)',
      );
    });
  });

  group('RunEntity.changeCount', () {
    test('reads checkpoint', () {
      const run = RunEntity(
        id: 'r1',
        conversationId: 'c1',
        state: RunState.awaitingApproval,
        prompt: 'hi',
        destinationRoot: '/tmp',
        checkpoint: {'changeCount': 3},
      );
      expect(run.changeCount, 3);
      expect(run.hasChanges, isTrue);
    });

    test('exposes the post-response review checkpoint', () {
      const run = RunEntity(
        id: 'r2',
        conversationId: 'c1',
        state: RunState.completed,
        outcome: RunOutcome.answered,
        prompt: 'hi',
        destinationRoot: '/tmp',
        checkpoint: {'reviewAvailable': true},
      );
      expect(run.canReviewResponse, isTrue);
    });
  });
}
