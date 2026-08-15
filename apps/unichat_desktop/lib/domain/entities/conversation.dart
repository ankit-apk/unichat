import 'package:equatable/equatable.dart';

import 'plan.dart';
import 'agent_profile.dart';

/// User-facing mode spine: Ask → Plan → Tickets → Execute (+ Workflow).
/// Legacy aliases (`change`/`implement`/`full`/`fast`) normalize to [execute].
enum ConversationMode {
  auto,
  ask,
  plan,
  tickets,
  execute,
  workflow,
  // deprecated aliases still accepted by the server
  change,
  implement,
  full,
  fast,
}

extension ConversationModeX on ConversationMode {
  String get apiValue => name;

  /// Canonical product mode (maps legacy aliases → execute).
  ConversationMode get canonical {
    switch (this) {
      case ConversationMode.change:
      case ConversationMode.implement:
      case ConversationMode.full:
      case ConversationMode.fast:
        return ConversationMode.execute;
      default:
        return this;
    }
  }

  static ConversationMode parse(String? raw) {
    if (raw == null || raw.isEmpty) return ConversationMode.auto;
    return ConversationMode.values.firstWhere(
      (m) => m.name == raw,
      orElse: () => ConversationMode.auto,
    );
  }
}

/// One chat / project session on the UniChat server.
class ConversationEntity extends Equatable {
  const ConversationEntity({
    required this.id,
    required this.title,
    required this.folder,
    required this.mode,
    required this.createdAt,
    required this.updatedAt,
    this.plan,
    this.proposer,
    this.reviewer,
  });

  final String id;
  final String title;

  /// Primary workspace path (roots[0]).
  final String folder;
  final ConversationMode mode;
  final DateTime createdAt;
  final DateTime updatedAt;
  final ConversationPlanEntity? plan;
  final AgentSelectionEntity? proposer;
  final AgentSelectionEntity? reviewer;

  ConversationEntity copyWith({
    String? id,
    String? title,
    String? folder,
    ConversationMode? mode,
    DateTime? createdAt,
    DateTime? updatedAt,
    ConversationPlanEntity? plan,
    bool clearPlan = false,
    AgentSelectionEntity? proposer,
    AgentSelectionEntity? reviewer,
    bool clearReviewer = false,
  }) {
    return ConversationEntity(
      id: id ?? this.id,
      title: title ?? this.title,
      folder: folder ?? this.folder,
      mode: mode ?? this.mode,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      plan: clearPlan ? null : (plan ?? this.plan),
      proposer: proposer ?? this.proposer,
      reviewer: clearReviewer ? null : (reviewer ?? this.reviewer),
    );
  }

  @override
  List<Object?> get props => [
    id,
    title,
    folder,
    mode,
    createdAt,
    updatedAt,
    plan,
    proposer,
    reviewer,
  ];
}
