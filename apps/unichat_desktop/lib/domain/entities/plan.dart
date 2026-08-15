import 'package:equatable/equatable.dart';

enum TicketStatus {
  queued,
  inProgress,
  review,
  done,
  blocked,
}

extension TicketStatusX on TicketStatus {
  String get apiValue {
    switch (this) {
      case TicketStatus.inProgress:
        return 'in_progress';
      default:
        return name;
    }
  }

  static TicketStatus parse(String? raw) {
    switch (raw) {
      case 'in_progress':
        return TicketStatus.inProgress;
      case 'review':
        return TicketStatus.review;
      case 'done':
        return TicketStatus.done;
      case 'blocked':
        return TicketStatus.blocked;
      default:
        return TicketStatus.queued;
    }
  }
}

enum PlanApprovalStatus {
  draft,
  approved,
  changesRequested,
}

extension PlanApprovalStatusX on PlanApprovalStatus {
  String get apiValue {
    switch (this) {
      case PlanApprovalStatus.changesRequested:
        return 'changes_requested';
      default:
        return name;
    }
  }

  static PlanApprovalStatus parse(String? raw) {
    switch (raw) {
      case 'approved':
        return PlanApprovalStatus.approved;
      case 'changes_requested':
        return PlanApprovalStatus.changesRequested;
      default:
        return PlanApprovalStatus.draft;
    }
  }
}

class PlanTicketEntity extends Equatable {
  const PlanTicketEntity({
    required this.id,
    required this.title,
    required this.description,
    required this.status,
    this.owner,
    this.activity,
    this.runId,
    this.dependsOn = const [],
    this.yields,
    this.execution,
  });

  final String id;
  final String title;
  final String description;
  final TicketStatus status;

  /// `editor` | `reviewer`
  final String? owner;
  final String? activity;
  final String? runId;
  final List<String> dependsOn;
  final String? yields;
  /// Certified snapshot-bound executor packet (Round Table tickets).
  final Map<String, dynamic>? execution;

  PlanTicketEntity copyWith({
    String? id,
    String? title,
    String? description,
    TicketStatus? status,
    String? owner,
    String? activity,
    String? runId,
    List<String>? dependsOn,
    String? yields,
    Map<String, dynamic>? execution,
  }) {
    return PlanTicketEntity(
      id: id ?? this.id,
      title: title ?? this.title,
      description: description ?? this.description,
      status: status ?? this.status,
      owner: owner ?? this.owner,
      activity: activity ?? this.activity,
      runId: runId ?? this.runId,
      dependsOn: dependsOn ?? this.dependsOn,
      yields: yields ?? this.yields,
      execution: execution ?? this.execution,
    );
  }

  @override
  List<Object?> get props => [
        id,
        title,
        description,
        status,
        owner,
        activity,
        runId,
        dependsOn,
        yields,
        execution,
      ];
}

class ConversationPlanEntity extends Equatable {
  const ConversationPlanEntity({
    this.goals = const [],
    this.risks = const [],
    this.steps = const [],
    this.openQuestions = const [],
    this.tickets = const [],
    this.rawText = '',
    required this.createdAt,
    required this.updatedAt,
    this.activeTicketId,
    this.reviewNotes,
    this.approvalStatus = PlanApprovalStatus.draft,
    this.approvedAt,
  });

  final List<String> goals;
  final List<String> risks;
  final List<String> steps;
  final List<String> openQuestions;
  final List<PlanTicketEntity> tickets;
  final String rawText;
  final DateTime createdAt;
  final DateTime updatedAt;
  final String? activeTicketId;
  final String? reviewNotes;
  final PlanApprovalStatus approvalStatus;
  final DateTime? approvedAt;

  bool get isApproved => approvalStatus == PlanApprovalStatus.approved;

  ConversationPlanEntity copyWith({
    List<String>? goals,
    List<String>? risks,
    List<String>? steps,
    List<String>? openQuestions,
    List<PlanTicketEntity>? tickets,
    String? rawText,
    DateTime? createdAt,
    DateTime? updatedAt,
    String? activeTicketId,
    String? reviewNotes,
    PlanApprovalStatus? approvalStatus,
    DateTime? approvedAt,
  }) {
    return ConversationPlanEntity(
      goals: goals ?? this.goals,
      risks: risks ?? this.risks,
      steps: steps ?? this.steps,
      openQuestions: openQuestions ?? this.openQuestions,
      tickets: tickets ?? this.tickets,
      rawText: rawText ?? this.rawText,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      activeTicketId: activeTicketId ?? this.activeTicketId,
      reviewNotes: reviewNotes ?? this.reviewNotes,
      approvalStatus: approvalStatus ?? this.approvalStatus,
      approvedAt: approvedAt ?? this.approvedAt,
    );
  }

  @override
  List<Object?> get props => [
        goals,
        risks,
        steps,
        openQuestions,
        tickets,
        rawText,
        createdAt,
        updatedAt,
        activeTicketId,
        reviewNotes,
        approvalStatus,
        approvedAt,
      ];
}
