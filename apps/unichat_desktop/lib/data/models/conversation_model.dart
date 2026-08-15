import '../../domain/entities/conversation.dart';
import '../../domain/entities/agent_profile.dart';
import '../../domain/entities/plan.dart';
import 'plan_model.dart';

/// JSON DTO for conversation list / create / get / patch payloads.
class ConversationModel {
  ConversationModel({
    required this.id,
    required this.title,
    required this.createdAt,
    required this.updatedAt,
    required this.roots,
    required this.baselineMode,
    this.mode,
    this.plan,
    this.latestRun,
    this.proposer,
    this.reviewer,
  });

  final String id;
  final String title;
  final String createdAt;
  final String updatedAt;
  final List<Map<String, dynamic>> roots;
  final String baselineMode;
  final String? mode;
  final Map<String, dynamic>? plan;
  final Map<String, dynamic>? latestRun;
  final Map<String, dynamic>? proposer;
  final Map<String, dynamic>? reviewer;

  /// Latest run summary from list endpoint (not on domain entity yet).
  Map<String, dynamic>? get latestRunSummary => latestRun;

  factory ConversationModel.fromJson(Map<String, dynamic> json) {
    final rootsRaw = json['roots'];
    final roots = <Map<String, dynamic>>[];
    if (rootsRaw is List) {
      for (final r in rootsRaw) {
        if (r is Map) roots.add(Map<String, dynamic>.from(r));
      }
    }
    Map<String, dynamic>? plan;
    final planRaw = json['plan'] ?? json['conversationPlan'];
    if (planRaw is Map) {
      final m = Map<String, dynamic>.from(planRaw);
      // Some payloads nest plan under plan.plan or wrap tickets only.
      final nested = m['plan'];
      if (nested is Map && m['tickets'] == null) {
        plan = Map<String, dynamic>.from(nested);
      } else {
        plan = m;
      }
    }

    Map<String, dynamic>? latestRun;
    final lr = json['latestRun'];
    if (lr is Map) latestRun = Map<String, dynamic>.from(lr);
    Map<String, dynamic>? proposer;
    final proposerRaw = json['proposer'];
    if (proposerRaw is Map) {
      proposer = Map<String, dynamic>.from(proposerRaw);
    }
    Map<String, dynamic>? reviewer;
    final reviewerRaw = json['reviewer'];
    if (reviewerRaw is Map) {
      reviewer = Map<String, dynamic>.from(reviewerRaw);
    }

    return ConversationModel(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      createdAt: json['createdAt']?.toString() ?? '',
      updatedAt: json['updatedAt']?.toString() ?? '',
      roots: roots,
      baselineMode: json['baselineMode']?.toString() ?? 'include_local',
      mode: json['mode']?.toString(),
      plan: plan,
      latestRun: latestRun,
      proposer: proposer,
      reviewer: reviewer,
    );
  }

  ConversationEntity toEntity() {
    final folder = roots.isNotEmpty
        ? roots.first['path']?.toString() ?? ''
        : '';
    final now = DateTime.fromMillisecondsSinceEpoch(0);
    return ConversationEntity(
      id: id,
      title: title.isEmpty ? 'Untitled' : title,
      folder: folder,
      mode: ConversationModeX.parse(mode),
      createdAt: DateTime.tryParse(createdAt) ?? now,
      updatedAt: DateTime.tryParse(updatedAt) ?? now,
      plan: plan == null ? null : _parsePlan(plan!),
      proposer: proposer == null
          ? null
          : AgentSelectionEntity.fromJson(proposer!),
      reviewer: reviewer == null
          ? null
          : AgentSelectionEntity.fromJson(reviewer!),
    );
  }

  static ConversationPlanEntity? _parsePlan(Map<String, dynamic> p) {
    try {
      // Prefer shared PlanModel mapping (goals/risks/dependsOn/activity…).
      final entity = PlanModel.fromJson(p).toEntity();
      if (entity.rawText.isEmpty && p['summary'] != null) {
        return entity.copyWith(rawText: p['summary']?.toString() ?? '');
      }
      return entity;
    } catch (_) {
      return null;
    }
  }
}
