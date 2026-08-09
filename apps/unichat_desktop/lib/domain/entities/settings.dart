import 'package:equatable/equatable.dart';

import 'agent_profile.dart';
import 'conversation.dart';
import 'persona.dart';
import 'workflow.dart';

/// App settings as consumed by the desktop client (pipeline + cast + agents).
class AppSettingsEntity extends Equatable {
  const AppSettingsEntity({
    this.defaultFolder = '',
    this.defaultMode = ConversationMode.auto,
    this.editorAgentId = 'grok',
    this.reviewerAgentId,
    this.maxRounds = 3,
    this.autoApply = false,
    this.personas = const [],
    this.workflows = const [],
    this.agents = const [],
    this.defaultWorkflowId,
    this.updatedAt,
  });

  final String defaultFolder;
  final ConversationMode defaultMode;
  final String editorAgentId;
  final String? reviewerAgentId;
  final int maxRounds;
  final bool autoApply;
  final List<PersonaEntity> personas;
  final List<WorkflowEntity> workflows;
  final List<AgentProfileEntity> agents;
  final String? defaultWorkflowId;
  final DateTime? updatedAt;

  AppSettingsEntity copyWith({
    String? defaultFolder,
    ConversationMode? defaultMode,
    String? editorAgentId,
    String? reviewerAgentId,
    bool clearReviewerAgentId = false,
    int? maxRounds,
    bool? autoApply,
    List<PersonaEntity>? personas,
    List<WorkflowEntity>? workflows,
    List<AgentProfileEntity>? agents,
    String? defaultWorkflowId,
    bool clearDefaultWorkflowId = false,
    DateTime? updatedAt,
  }) {
    return AppSettingsEntity(
      defaultFolder: defaultFolder ?? this.defaultFolder,
      defaultMode: defaultMode ?? this.defaultMode,
      editorAgentId: editorAgentId ?? this.editorAgentId,
      reviewerAgentId: clearReviewerAgentId
          ? null
          : (reviewerAgentId ?? this.reviewerAgentId),
      maxRounds: maxRounds ?? this.maxRounds,
      autoApply: autoApply ?? this.autoApply,
      personas: personas ?? this.personas,
      workflows: workflows ?? this.workflows,
      agents: agents ?? this.agents,
      defaultWorkflowId: clearDefaultWorkflowId
          ? null
          : (defaultWorkflowId ?? this.defaultWorkflowId),
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  @override
  List<Object?> get props => [
        defaultFolder,
        defaultMode,
        editorAgentId,
        reviewerAgentId,
        maxRounds,
        autoApply,
        personas,
        workflows,
        agents,
        defaultWorkflowId,
        updatedAt,
      ];
}
