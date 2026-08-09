import 'package:equatable/equatable.dart';

/// What a workflow step asks the persona to do.
enum WorkflowStepJob {
  ask,
  plan,
  reviewPlan,
  edit,
  review,
  implement,
  custom,
}

extension WorkflowStepJobX on WorkflowStepJob {
  String get apiValue {
    switch (this) {
      case WorkflowStepJob.reviewPlan:
        return 'review_plan';
      default:
        return name;
    }
  }

  static WorkflowStepJob parse(String? raw) {
    switch (raw) {
      case 'ask':
        return WorkflowStepJob.ask;
      case 'plan':
        return WorkflowStepJob.plan;
      case 'review_plan':
        return WorkflowStepJob.reviewPlan;
      case 'edit':
        return WorkflowStepJob.edit;
      case 'review':
        return WorkflowStepJob.review;
      case 'implement':
        return WorkflowStepJob.implement;
      case 'custom':
        return WorkflowStepJob.custom;
      default:
        return WorkflowStepJob.custom;
    }
  }
}

/// Human labels for workflow step jobs (UI presets).
const Map<String, String> kWorkflowJobLabels = {
  'ask': 'Answer or investigate',
  'plan': 'Create a plan',
  'review_plan': 'Review plan',
  'edit': 'Change code',
  'review': 'Review code',
  'implement': 'Implement a ticket',
  'custom': 'Custom (advanced)',
};

String workflowJobLabel(String job) =>
    kWorkflowJobLabels[job] ?? job.replaceAll('_', ' ');

String workflowJobLabelFor(WorkflowStepJob job) =>
    workflowJobLabel(job.apiValue);

/// Jobs that can mutate the isolation tree.
const Set<String> kWriteCapableWorkflowJobs = {
  'edit',
  'implement',
  'custom',
};

/// Whether [job] (api string or enum name) can change files.
bool isWriteCapableJob(String job) => kWriteCapableWorkflowJobs.contains(job);

bool isWriteCapableStepJob(WorkflowStepJob job) =>
    isWriteCapableJob(job.apiValue);

/// One step in a Team Recipe (workflow).
class WorkflowStepEntity extends Equatable {
  const WorkflowStepEntity({
    required this.id,
    required this.personaId,
    required this.agentId,
    required this.job,
    this.label,
    this.instructions,
    this.awaitApproval = false,
  });

  final String id;
  final String personaId;
  final String agentId;
  final WorkflowStepJob job;
  final String? label;
  final String? instructions;
  final bool awaitApproval;

  String get displayLabel => label ?? workflowJobLabelFor(job);

  WorkflowStepEntity copyWith({
    String? id,
    String? personaId,
    String? agentId,
    WorkflowStepJob? job,
    String? label,
    String? instructions,
    bool? awaitApproval,
  }) {
    return WorkflowStepEntity(
      id: id ?? this.id,
      personaId: personaId ?? this.personaId,
      agentId: agentId ?? this.agentId,
      job: job ?? this.job,
      label: label ?? this.label,
      instructions: instructions ?? this.instructions,
      awaitApproval: awaitApproval ?? this.awaitApproval,
    );
  }

  @override
  List<Object?> get props =>
      [id, personaId, agentId, job, label, instructions, awaitApproval];
}

/// Team recipe: ordered multi-persona pipeline.
class WorkflowEntity extends Equatable {
  const WorkflowEntity({
    required this.id,
    required this.name,
    this.description,
    this.steps = const [],
    this.createdAt,
    this.updatedAt,
  });

  final String id;
  final String name;
  final String? description;
  final List<WorkflowStepEntity> steps;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  WorkflowEntity copyWith({
    String? id,
    String? name,
    String? description,
    List<WorkflowStepEntity>? steps,
    DateTime? createdAt,
    DateTime? updatedAt,
  }) {
    return WorkflowEntity(
      id: id ?? this.id,
      name: name ?? this.name,
      description: description ?? this.description,
      steps: steps ?? this.steps,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  @override
  List<Object?> get props =>
      [id, name, description, steps, createdAt, updatedAt];
}

/// File-changing recipes must review the final declared write surface.
/// Read-only recipes (ask / plan / review_plan) do not require code review.
///
/// Mirrors `workflowSafetyError` in `src/orchestrator/personas.ts`.
String? workflowSafetyError(WorkflowEntity workflow) {
  var lastWriteIndex = -1;
  for (var i = 0; i < workflow.steps.length; i++) {
    if (isWriteCapableStepJob(workflow.steps[i].job)) {
      lastWriteIndex = i;
    }
  }
  if (lastWriteIndex < 0) return null;

  var finalReviewIndex = -1;
  for (var i = 0; i < workflow.steps.length; i++) {
    if (workflow.steps[i].job == WorkflowStepJob.review) {
      finalReviewIndex = i;
    }
  }
  if (finalReviewIndex > lastWriteIndex) return null;

  return 'Team recipe "${workflow.name}" can change files but has no concrete '
      'code review after its final write-capable step. Add a Review code step '
      'after the last Change code / Implement ticket / Custom step.';
}
