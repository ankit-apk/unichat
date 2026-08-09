import '../../domain/entities/conversation.dart';
import '../../domain/entities/plan.dart';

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
    final planRaw = json['plan'];
    if (planRaw is Map) plan = Map<String, dynamic>.from(planRaw);

    Map<String, dynamic>? latestRun;
    final lr = json['latestRun'];
    if (lr is Map) latestRun = Map<String, dynamic>.from(lr);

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
    );
  }

  ConversationEntity toEntity() {
    final folder =
        roots.isNotEmpty ? roots.first['path']?.toString() ?? '' : '';
    final now = DateTime.fromMillisecondsSinceEpoch(0);
    return ConversationEntity(
      id: id,
      title: title.isEmpty ? 'Untitled' : title,
      folder: folder,
      mode: ConversationModeX.parse(mode),
      createdAt: DateTime.tryParse(createdAt) ?? now,
      updatedAt: DateTime.tryParse(updatedAt) ?? now,
      plan: plan == null ? null : _parsePlan(plan!),
    );
  }

  static ConversationPlanEntity? _parsePlan(Map<String, dynamic> p) {
    try {
      final ticketsRaw = p['tickets'];
      final tickets = <PlanTicketEntity>[];
      if (ticketsRaw is List) {
        for (final t in ticketsRaw) {
          if (t is! Map) continue;
          final m = Map<String, dynamic>.from(t);
          tickets.add(
            PlanTicketEntity(
              id: m['id']?.toString() ?? '',
              title: m['title']?.toString() ?? '',
              description: m['description']?.toString() ?? '',
              status: TicketStatusX.parse(m['status']?.toString()),
              owner: m['owner']?.toString(),
              runId: m['runId']?.toString(),
            ),
          );
        }
      }
      final now = DateTime.fromMillisecondsSinceEpoch(0);
      return ConversationPlanEntity(
        approvalStatus:
            PlanApprovalStatusX.parse(p['approvalStatus']?.toString()),
        tickets: tickets,
        rawText: p['rawText']?.toString() ?? p['summary']?.toString() ?? '',
        createdAt: DateTime.tryParse(p['createdAt']?.toString() ?? '') ?? now,
        updatedAt: DateTime.tryParse(p['updatedAt']?.toString() ?? '') ?? now,
        approvedAt: DateTime.tryParse(p['approvedAt']?.toString() ?? ''),
      );
    } catch (_) {
      return null;
    }
  }
}
