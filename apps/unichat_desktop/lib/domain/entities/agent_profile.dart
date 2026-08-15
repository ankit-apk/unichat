import 'package:equatable/equatable.dart';

class AgentSelectionEntity extends Equatable {
  const AgentSelectionEntity({
    required this.agentId,
    this.model,
    this.reasoning,
  });

  final String agentId;
  final String? model;
  final String? reasoning;

  Map<String, dynamic> toJson() => {
    'agentId': agentId,
    if (model != null && model!.isNotEmpty) 'model': model,
    if (reasoning != null && reasoning!.isNotEmpty) 'reasoning': reasoning,
  };

  factory AgentSelectionEntity.fromJson(Map<String, dynamic> json) =>
      AgentSelectionEntity(
        agentId: json['agentId']?.toString() ?? '',
        model: json['model']?.toString(),
        reasoning: json['reasoning']?.toString(),
      );

  @override
  List<Object?> get props => [agentId, model, reasoning];
}

class AgentModelChoiceEntity extends Equatable {
  const AgentModelChoiceEntity({required this.id, required this.name});

  final String id;
  final String name;

  @override
  List<Object?> get props => [id, name];
}

/// User-facing agent profile: launch recipe + role eligibility.
class AgentProfileEntity extends Equatable {
  const AgentProfileEntity({
    required this.id,
    required this.name,
    this.source = 'user',
    this.enabled = true,
    this.rolesAllowed = const ['primary', 'reviewer'],
    required this.command,
    this.args = const [],
    this.env = const {},
    this.configDefaults = const {},
    this.models = const [],
    this.defaultModel,
  });

  final String id;
  final String name;

  /// `builtin` | `user`
  final String source;
  final bool enabled;

  /// Roles this agent may fill (`primary`, `reviewer`).
  final List<String> rolesAllowed;
  final String command;
  final List<String> args;
  final Map<String, String> env;

  /// Default ACP session config option values (model, thought_level, …).
  final Map<String, dynamic> configDefaults;
  final List<AgentModelChoiceEntity> models;
  final String? defaultModel;

  bool get isBuiltin => source == 'builtin';

  AgentProfileEntity copyWith({
    String? id,
    String? name,
    String? source,
    bool? enabled,
    List<String>? rolesAllowed,
    String? command,
    List<String>? args,
    Map<String, String>? env,
    Map<String, dynamic>? configDefaults,
    List<AgentModelChoiceEntity>? models,
    String? defaultModel,
  }) {
    return AgentProfileEntity(
      id: id ?? this.id,
      name: name ?? this.name,
      source: source ?? this.source,
      enabled: enabled ?? this.enabled,
      rolesAllowed: rolesAllowed ?? this.rolesAllowed,
      command: command ?? this.command,
      args: args ?? this.args,
      env: env ?? this.env,
      configDefaults: configDefaults ?? this.configDefaults,
      models: models ?? this.models,
      defaultModel: defaultModel ?? this.defaultModel,
    );
  }

  @override
  List<Object?> get props => [
    id,
    name,
    source,
    enabled,
    rolesAllowed,
    command,
    args,
    env,
    configDefaults,
    models,
    defaultModel,
  ];
}
