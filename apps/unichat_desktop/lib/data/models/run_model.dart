import '../../domain/entities/run.dart';

/// JSON DTO for run records.
class RunModel {
  RunModel({
    required this.id,
    required this.conversationId,
    required this.state,
    required this.destinationRoot,
    required this.prompt,
    this.error,
    this.patchBundlePath,
    this.checkpoint,
    this.taskContext,
    this.outcome,
  });

  final String id;
  final String conversationId;
  final String state;
  final String destinationRoot;
  final String prompt;
  final String? error;
  final String? patchBundlePath;
  final Map<String, dynamic>? checkpoint;
  final Map<String, dynamic>? taskContext;
  final String? outcome;

  factory RunModel.fromJson(Map<String, dynamic> json) {
    Map<String, dynamic>? checkpoint;
    final c = json['checkpoint'];
    if (c is Map) checkpoint = Map<String, dynamic>.from(c);

    Map<String, dynamic>? taskContext;
    final t = json['taskContext'];
    if (t is Map) taskContext = Map<String, dynamic>.from(t);

    return RunModel(
      id: json['id']?.toString() ?? '',
      conversationId: json['conversationId']?.toString() ?? '',
      state: json['state']?.toString() ?? '',
      destinationRoot: json['destinationRoot']?.toString() ?? '',
      prompt: json['prompt']?.toString() ?? '',
      error: json['error']?.toString(),
      patchBundlePath: json['patchBundlePath']?.toString(),
      checkpoint: checkpoint,
      taskContext: taskContext,
      outcome: json['outcome']?.toString(),
    );
  }

  RunEntity toEntity() {
    return RunEntity(
      id: id,
      conversationId: conversationId,
      state: RunStateX.parse(state),
      outcome: RunOutcomeX.parse(outcome),
      prompt: prompt,
      destinationRoot: destinationRoot,
      patchBundlePath: patchBundlePath,
      error: error,
      checkpoint: checkpoint,
      taskContext: taskContext,
    );
  }
}
