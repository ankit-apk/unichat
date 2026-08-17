import '../../domain/entities/plan.dart';
import 'json_helpers.dart';

/// JSON DTO for conversation plan board.
class PlanModel {
  PlanModel({required this.json});

  final Map<String, dynamic> json;

  factory PlanModel.fromJson(Map<String, dynamic> json) =>
      PlanModel(json: Map<String, dynamic>.from(json));

  Map<String, dynamic> toJson() => json;

  ConversationPlanEntity toEntity() {
    final tickets = <PlanTicketEntity>[];
    for (final t in asMapList(json['tickets'])) {
      tickets.add(
        PlanTicketEntity(
          id: t['id']?.toString() ?? '',
          title: t['title']?.toString() ?? '',
          description:
              t['description']?.toString() ?? t['detail']?.toString() ?? '',
          status: TicketStatusX.parse(t['status']?.toString()),
          owner: t['owner']?.toString(),
          activity: t['activity']?.toString(),
          runId: t['runId']?.toString(),
          dependsOn: asStringList(t['dependsOn'] ?? t['depends_on']),
          yields: t['yields']?.toString(),
          execution: t['execution'] is Map
              ? Map<String, dynamic>.from(t['execution'] as Map)
              : null,
        ),
      );
    }

    return ConversationPlanEntity(
      goals: asStringList(json['goals']),
      risks: asStringList(json['risks']),
      steps: asStringList(json['steps']),
      openQuestions: asStringList(json['openQuestions']),
      tickets: tickets,
      rawText: json['rawText']?.toString() ?? '',
      createdAt: parseDateTime(json['createdAt']),
      updatedAt: parseDateTime(json['updatedAt']),
      activeTicketId: json['activeTicketId']?.toString(),
      reviewNotes: json['reviewNotes']?.toString(),
      approvalStatus: PlanApprovalStatusX.parse(
        json['approvalStatus']?.toString(),
      ),
      approvedAt: parseDateTimeOrNull(json['approvedAt']),
    );
  }
}
