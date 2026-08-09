import '../../domain/entities/agent_profile.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/entities/persona.dart';
import '../../domain/entities/settings.dart';
import '../../domain/entities/workflow.dart';

/// JSON DTO for `GET/PATCH /api/settings`.
class SettingsModel {
  SettingsModel({
    required this.pipeline,
    required this.agents,
    required this.updatedAt,
    this.personas = const [],
    this.workflows = const [],
  });

  final Map<String, dynamic> pipeline;
  final List<Map<String, dynamic>> agents;
  final List<Map<String, dynamic>> personas;
  final List<Map<String, dynamic>> workflows;
  final String updatedAt;

  factory SettingsModel.fromJson(Map<String, dynamic> json) {
    final pipelineRaw = json['pipeline'];
    final pipeline = pipelineRaw is Map
        ? Map<String, dynamic>.from(pipelineRaw)
        : <String, dynamic>{};

    return SettingsModel(
      pipeline: pipeline,
      agents: _mapList(json['agents']),
      personas: _mapList(json['personas']),
      workflows: _mapList(json['workflows']),
      updatedAt: json['updatedAt']?.toString() ?? '',
    );
  }

  Map<String, dynamic> toPatchBody(AppSettingsEntity settings) {
    return {
      'pipeline': {
        'defaultFolder': settings.defaultFolder,
        'defaultMode': settings.defaultMode.apiValue,
        'editorAgentId': settings.editorAgentId,
        if (settings.reviewerAgentId != null)
          'reviewerAgentId': settings.reviewerAgentId,
        'maxRounds': settings.maxRounds,
        'autoApplyDefault': settings.autoApply,
        if (settings.defaultWorkflowId != null)
          'defaultWorkflowId': settings.defaultWorkflowId,
      },
      'personas': settings.personas
          .map(
            (p) => {
              'id': p.id,
              'name': p.name,
              'agentId': p.agentId,
              'systemPrompt': p.systemPrompt,
              'access': p.access.apiValue,
            },
          )
          .toList(),
      'workflows': settings.workflows
          .map(
            (w) => {
              'id': w.id,
              'name': w.name,
              if (w.description != null) 'description': w.description,
              'steps': w.steps
                  .map(
                    (s) => {
                      'id': s.id,
                      'personaId': s.personaId,
                      'agentId': s.agentId,
                      'job': s.job.apiValue,
                      if (s.label != null) 'label': s.label,
                      if (s.instructions != null)
                        'instructions': s.instructions,
                      'awaitApproval': s.awaitApproval,
                    },
                  )
                  .toList(),
            },
          )
          .toList(),
    };
  }

  AppSettingsEntity toEntity() {
    final p = pipeline;
    return AppSettingsEntity(
      defaultFolder: p['defaultFolder']?.toString() ?? '',
      defaultMode: ConversationModeX.parse(p['defaultMode']?.toString()),
      editorAgentId: p['editorAgentId']?.toString() ?? 'grok',
      reviewerAgentId: p['reviewerAgentId']?.toString(),
      maxRounds: _asInt(p['maxRounds'], fallback: 3),
      autoApply: p['autoApplyDefault'] == true || p['autoApply'] == true,
      personas: personas.map(_personaToEntity).toList(),
      workflows: workflows.map(_workflowToEntity).toList(),
      agents: agents.map(_agentToEntity).toList(),
      defaultWorkflowId: p['defaultWorkflowId']?.toString(),
      updatedAt: DateTime.tryParse(updatedAt),
    );
  }

  static List<Map<String, dynamic>> _mapList(Object? raw) {
    if (raw is! List) return [];
    final out = <Map<String, dynamic>>[];
    for (final item in raw) {
      if (item is Map) out.add(Map<String, dynamic>.from(item));
    }
    return out;
  }

  static PersonaEntity _personaToEntity(Map<String, dynamic> json) {
    return PersonaEntity(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      agentId: json['agentId']?.toString() ?? '',
      systemPrompt: json['systemPrompt']?.toString() ?? '',
      access: PersonaAccessX.parse(json['access']?.toString()),
    );
  }

  static WorkflowEntity _workflowToEntity(Map<String, dynamic> json) {
    final stepsRaw = json['steps'];
    final steps = <WorkflowStepEntity>[];
    if (stepsRaw is List) {
      for (final s in stepsRaw) {
        if (s is! Map) continue;
        final m = Map<String, dynamic>.from(s);
        steps.add(
          WorkflowStepEntity(
            id: m['id']?.toString() ?? '',
            personaId: m['personaId']?.toString() ?? '',
            agentId: m['agentId']?.toString() ?? '',
            job: WorkflowStepJobX.parse(m['job']?.toString()),
            label: m['label']?.toString(),
            instructions: m['instructions']?.toString(),
            awaitApproval: m['awaitApproval'] == true,
          ),
        );
      }
    }
    return WorkflowEntity(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      steps: steps,
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? ''),
      updatedAt: DateTime.tryParse(json['updatedAt']?.toString() ?? ''),
    );
  }

  static AgentProfileEntity _agentToEntity(Map<String, dynamic> json) {
    final argsRaw = json['args'];
    final args = <String>[];
    if (argsRaw is List) {
      for (final a in argsRaw) {
        args.add(a.toString());
      }
    }
    final envRaw = json['env'];
    final env = <String, String>{};
    if (envRaw is Map) {
      envRaw.forEach((k, v) => env[k.toString()] = v.toString());
    }
    final rolesRaw = json['rolesAllowed'];
    final roles = <String>[];
    if (rolesRaw is List) {
      for (final r in rolesRaw) {
        roles.add(r.toString());
      }
    }
    Map<String, dynamic> configDefaults = const {};
    final c = json['configDefaults'];
    if (c is Map) configDefaults = Map<String, dynamic>.from(c);

    return AgentProfileEntity(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      source: json['source']?.toString() ?? 'user',
      enabled: json['enabled'] != false,
      rolesAllowed:
          roles.isEmpty ? const ['primary', 'reviewer'] : roles,
      command: json['command']?.toString() ?? '',
      args: args,
      env: env,
      configDefaults: configDefaults,
    );
  }

  static int _asInt(Object? v, {int fallback = 0}) {
    if (v is int) return v;
    if (v is num) return v.toInt();
    if (v is String) return int.tryParse(v) ?? fallback;
    return fallback;
  }
}
