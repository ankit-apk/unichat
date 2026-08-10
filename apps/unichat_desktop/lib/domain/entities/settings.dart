import 'package:equatable/equatable.dart';

import 'agent_profile.dart';
import 'conversation.dart';
import 'persona.dart';
import 'workflow.dart';

/// Baseline capture mode for new runs.
enum BaselineMode {
  includeLocal,
  fromHead,
}

extension BaselineModeX on BaselineMode {
  String get apiValue {
    switch (this) {
      case BaselineMode.includeLocal:
        return 'include_local';
      case BaselineMode.fromHead:
        return 'from_head';
    }
  }

  String get label {
    switch (this) {
      case BaselineMode.includeLocal:
        return 'include_local — current dirty workspace';
      case BaselineMode.fromHead:
        return 'from_head — git HEAD only';
    }
  }

  static BaselineMode parse(String? raw) {
    switch (raw) {
      case 'from_head':
        return BaselineMode.fromHead;
      default:
        return BaselineMode.includeLocal;
    }
  }
}

/// App settings as consumed by the desktop client (pipeline + cast + agents).
class AppSettingsEntity extends Equatable {
  const AppSettingsEntity({
    this.defaultFolder = '',
    this.defaultMode = ConversationMode.auto,
    this.editorAgentId = 'grok',
    this.reviewerAgentId,
    this.maxRounds = 3,
    this.autoApply = false,
    this.defaultTestCommand = '',
    this.defaultBaselineMode = BaselineMode.includeLocal,
    this.skipReviewDefault = false,
    this.autoApprovePermissions = false,
    this.notificationSounds = true,
    this.clarifyFirst = false,
    this.reviewPlanWithSecondAgent = true,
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
  final String defaultTestCommand;
  final BaselineMode defaultBaselineMode;
  final bool skipReviewDefault;
  final bool autoApprovePermissions;
  final bool notificationSounds;
  final bool clarifyFirst;
  final bool reviewPlanWithSecondAgent;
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
    String? defaultTestCommand,
    BaselineMode? defaultBaselineMode,
    bool? skipReviewDefault,
    bool? autoApprovePermissions,
    bool? notificationSounds,
    bool? clarifyFirst,
    bool? reviewPlanWithSecondAgent,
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
      defaultTestCommand: defaultTestCommand ?? this.defaultTestCommand,
      defaultBaselineMode: defaultBaselineMode ?? this.defaultBaselineMode,
      skipReviewDefault: skipReviewDefault ?? this.skipReviewDefault,
      autoApprovePermissions:
          autoApprovePermissions ?? this.autoApprovePermissions,
      notificationSounds: notificationSounds ?? this.notificationSounds,
      clarifyFirst: clarifyFirst ?? this.clarifyFirst,
      reviewPlanWithSecondAgent:
          reviewPlanWithSecondAgent ?? this.reviewPlanWithSecondAgent,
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
        defaultTestCommand,
        defaultBaselineMode,
        skipReviewDefault,
        autoApprovePermissions,
        notificationSounds,
        clarifyFirst,
        reviewPlanWithSecondAgent,
        personas,
        workflows,
        agents,
        defaultWorkflowId,
        updatedAt,
      ];
}
