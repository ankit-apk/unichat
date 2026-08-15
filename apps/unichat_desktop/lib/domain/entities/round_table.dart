/// Round Table is an ordered, read-only consensus relay that emits certified
/// executor tickets only after every configured model pair ratifies one plan.
enum SeatTick { pending, speaking, green, red }

enum RoundTableState { created, running, settled, failed, exported }

class RoundTableSeat {
  const RoundTableSeat({
    required this.id,
    required this.name,
    required this.agentId,
    required this.role,
    required this.tick,
    this.model,
    this.reasoning,
    this.lastSnippet,
  });

  final String id;
  final String name;
  final String agentId;
  final String? model;
  final String? reasoning;
  final String role;
  final SeatTick tick;
  final String? lastSnippet;

  String get modelLabel => model?.isNotEmpty == true ? model! : name;

  factory RoundTableSeat.fromJson(Map<String, dynamic> json) {
    return RoundTableSeat(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      agentId: json['agentId']?.toString() ?? '',
      model: json['model']?.toString(),
      reasoning: json['reasoning']?.toString(),
      role: json['role']?.toString() ?? 'proposer',
      tick: seatTickFrom(json['tick']?.toString()),
      lastSnippet: json['lastSnippet']?.toString(),
    );
  }
}

class RoundTableGroup {
  const RoundTableGroup({
    required this.id,
    required this.name,
    required this.seats,
    required this.tick,
    this.rounds = 0,
    this.proposalVersion,
    this.agreementSummary,
    this.lastSummary,
  });

  final String id;
  final String name;
  final List<RoundTableSeat> seats;
  final SeatTick tick;
  final int rounds;
  final int? proposalVersion;
  final String? agreementSummary;
  final String? lastSummary;

  factory RoundTableGroup.fromJson(Map<String, dynamic> json) {
    return RoundTableGroup(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      seats: _maps(json['seats']).map(RoundTableSeat.fromJson).toList(),
      tick: seatTickFrom(json['tick']?.toString()),
      rounds: _int(json['rounds']),
      proposalVersion: _nullableInt(json['proposalVersion']),
      agreementSummary: json['agreementSummary']?.toString(),
      lastSummary: json['lastSummary']?.toString(),
    );
  }
}

class RoundTableProposal {
  const RoundTableProposal({
    this.summary = '',
    this.goals = const [],
    this.constraints = const [],
    this.approach = const [],
    this.risks = const [],
    this.acceptanceCriteria = const [],
    this.openQuestions = const [],
    this.version = 0,
  });

  final String summary;
  final List<String> goals;
  final List<String> constraints;
  final List<String> approach;
  final List<String> risks;
  final List<String> acceptanceCriteria;
  final List<String> openQuestions;
  final int version;

  factory RoundTableProposal.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const RoundTableProposal();
    return RoundTableProposal(
      summary: json['summary']?.toString() ?? '',
      goals: _strings(json['goals']),
      constraints: _strings(json['constraints']),
      approach: _strings(json['approach']),
      risks: _strings(json['risks']),
      acceptanceCriteria: _strings(
        json['acceptanceCriteria'] ?? json['acceptance_criteria'],
      ),
      openQuestions: _strings(json['openQuestions'] ?? json['open_questions']),
      version: _int(json['version']),
    );
  }
}

class RoundTableFileInstruction {
  const RoundTableFileInstruction({
    required this.path,
    required this.operation,
    this.startLine,
    this.endLine,
    this.symbol,
    this.instructions = const [],
    this.anchorHash,
  });

  final String path;
  final String operation;
  final int? startLine;
  final int? endLine;
  final String? symbol;
  final List<String> instructions;
  final String? anchorHash;

  String get location {
    if (operation == 'create') return 'new file';
    if (startLine == null) return symbol ?? 'existing file';
    return endLine == null || endLine == startLine
        ? 'line $startLine'
        : 'lines $startLine–$endLine';
  }

  factory RoundTableFileInstruction.fromJson(Map<String, dynamic> json) {
    return RoundTableFileInstruction(
      path: json['path']?.toString() ?? '',
      operation: json['operation']?.toString() ?? 'modify',
      startLine: _nullableInt(json['startLine'] ?? json['start_line']),
      endLine: _nullableInt(json['endLine'] ?? json['end_line']),
      symbol: json['symbol']?.toString(),
      instructions: _strings(json['instructions']),
      anchorHash: (json['anchorHash'] ?? json['anchor_hash'])?.toString(),
    );
  }
}

class RoundTableValidationStep {
  const RoundTableValidationStep({
    required this.command,
    required this.expected,
  });

  final String command;
  final String expected;

  factory RoundTableValidationStep.fromJson(Map<String, dynamic> json) {
    return RoundTableValidationStep(
      command: json['command']?.toString() ?? '',
      expected: json['expected']?.toString() ?? '',
    );
  }
}

class RoundTableExecutionSpec {
  const RoundTableExecutionSpec({
    required this.baselineId,
    required this.objective,
    this.context = const [],
    this.fileChanges = const [],
    this.acceptanceCriteria = const [],
    this.tests = const [],
    this.outOfScope = const [],
    this.researchComplete = false,
  });

  final String baselineId;
  final String objective;
  final List<String> context;
  final List<RoundTableFileInstruction> fileChanges;
  final List<String> acceptanceCriteria;
  final List<RoundTableValidationStep> tests;
  final List<String> outOfScope;
  final bool researchComplete;

  factory RoundTableExecutionSpec.fromJson(Map<String, dynamic> json) {
    return RoundTableExecutionSpec(
      baselineId:
          (json['baselineId'] ?? json['baseline_id'])?.toString() ?? '',
      objective: json['objective']?.toString() ?? '',
      context: _strings(json['context']),
      fileChanges: _maps(json['fileChanges'] ?? json['file_changes'])
          .map(RoundTableFileInstruction.fromJson)
          .toList(),
      acceptanceCriteria: _strings(
        json['acceptanceCriteria'] ?? json['acceptance_criteria'],
      ),
      tests: _maps(json['tests'])
          .map(RoundTableValidationStep.fromJson)
          .toList(),
      outOfScope: _strings(json['outOfScope'] ?? json['out_of_scope']),
      researchComplete:
          json['researchComplete'] == true || json['research_complete'] == true,
    );
  }
}

class RoundTableTicket {
  const RoundTableTicket({
    required this.id,
    required this.title,
    required this.description,
    this.status = 'queued',
    this.dependsOn = const [],
    this.yields,
    this.execution,
  });

  final String id;
  final String title;
  final String description;
  final String status;
  final List<String> dependsOn;
  final String? yields;
  final RoundTableExecutionSpec? execution;

  factory RoundTableTicket.fromJson(Map<String, dynamic> json) {
    final execution = json['execution'];
    return RoundTableTicket(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      status: json['status']?.toString() ?? 'queued',
      dependsOn: _strings(json['dependsOn'] ?? json['depends_on']),
      yields: json['yields']?.toString(),
      execution: execution is Map
          ? RoundTableExecutionSpec.fromJson(
              Map<String, dynamic>.from(execution),
            )
          : null,
    );
  }
}

class RoundTablePlan {
  const RoundTablePlan({
    this.goals = const [],
    this.risks = const [],
    this.tickets = const [],
  });

  final List<String> goals;
  final List<String> risks;
  final List<RoundTableTicket> tickets;

  factory RoundTablePlan.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const RoundTablePlan();
    return RoundTablePlan(
      goals: _strings(json['goals']),
      risks: _strings(json['risks']),
      tickets: _maps(json['tickets']).map(RoundTableTicket.fromJson).toList(),
    );
  }
}

class RoundTableTicketReadiness {
  const RoundTableTicketReadiness({
    required this.ok,
    this.baselineId = '',
    this.errors = const [],
    this.auditedByGroupIds = const [],
  });

  final bool ok;
  final String baselineId;
  final List<String> errors;
  final List<String> auditedByGroupIds;

  factory RoundTableTicketReadiness.fromJson(Map<String, dynamic> json) {
    return RoundTableTicketReadiness(
      ok: json['ok'] == true,
      baselineId: json['baselineId']?.toString() ?? '',
      errors: _strings(json['errors']),
      auditedByGroupIds: _strings(json['auditedByGroupIds']),
    );
  }
}

class RoundTableRoom {
  const RoundTableRoom({
    required this.id,
    required this.folder,
    required this.prompt,
    required this.state,
    required this.phase,
    required this.groups,
    this.currentGroupIndex,
    this.proposal,
    this.plan,
    this.ticketReadiness,
    this.error,
    this.exportedConversationId,
  });

  final String id;
  final String folder;
  final String prompt;
  final RoundTableState state;
  final String phase;
  final int? currentGroupIndex;
  final List<RoundTableGroup> groups;
  final RoundTableProposal? proposal;
  final RoundTablePlan? plan;
  final RoundTableTicketReadiness? ticketReadiness;
  final String? error;
  final String? exportedConversationId;

  factory RoundTableRoom.fromJson(Map<String, dynamic> json) {
    final proposal = json['proposal'];
    final plan = json['plan'];
    final readiness = json['ticketReadiness'];
    return RoundTableRoom(
      id: json['id']?.toString() ?? '',
      folder: json['folder']?.toString() ?? '',
      prompt: json['prompt']?.toString() ?? '',
      state: roomStateFrom(json['state']?.toString()),
      phase: json['phase']?.toString() ?? 'setup',
      currentGroupIndex: _nullableInt(json['currentGroupIndex']),
      groups: _maps(json['groups']).map(RoundTableGroup.fromJson).toList(),
      proposal: proposal is Map
          ? RoundTableProposal.fromJson(Map<String, dynamic>.from(proposal))
          : null,
      plan: plan is Map
          ? RoundTablePlan.fromJson(Map<String, dynamic>.from(plan))
          : null,
      ticketReadiness: readiness is Map
          ? RoundTableTicketReadiness.fromJson(
              Map<String, dynamic>.from(readiness),
            )
          : null,
      error: json['error']?.toString(),
      exportedConversationId: json['exportedConversationId']?.toString(),
    );
  }
}

class RoundTableEvent {
  const RoundTableEvent({
    required this.type,
    required this.at,
    required this.roomId,
    this.groupId,
    this.seatId,
    this.tick,
    this.name,
    this.text,
    this.phase,
    this.error,
    this.room,
    this.plan,
    this.proposal,
  });

  final String type;
  final String at;
  final String roomId;
  final String? groupId;
  final String? seatId;
  final SeatTick? tick;
  final String? name;
  final String? text;
  final String? phase;
  final String? error;
  final RoundTableRoom? room;
  final RoundTablePlan? plan;
  final RoundTableProposal? proposal;

  factory RoundTableEvent.fromJson(Map<String, dynamic> json) {
    final room = json['room'];
    final plan = json['plan'];
    final proposal = json['proposal'];
    return RoundTableEvent(
      type: json['type']?.toString() ?? '',
      at: json['at']?.toString() ?? '',
      roomId: json['roomId']?.toString() ?? '',
      groupId: json['groupId']?.toString(),
      seatId: json['seatId']?.toString(),
      tick: json['tick'] != null
          ? seatTickFrom(json['tick'].toString())
          : null,
      name: json['name']?.toString(),
      text: json['text']?.toString(),
      phase: json['phase']?.toString(),
      error: json['error']?.toString(),
      room: room is Map
          ? RoundTableRoom.fromJson(Map<String, dynamic>.from(room))
          : null,
      plan: plan is Map
          ? RoundTablePlan.fromJson(Map<String, dynamic>.from(plan))
          : null,
      proposal: proposal is Map
          ? RoundTableProposal.fromJson(Map<String, dynamic>.from(proposal))
          : null,
    );
  }
}

SeatTick seatTickFrom(String? raw) {
  switch ((raw ?? '').toLowerCase()) {
    case 'speaking':
      return SeatTick.speaking;
    case 'green':
      return SeatTick.green;
    case 'red':
      return SeatTick.red;
    default:
      return SeatTick.pending;
  }
}

RoundTableState roomStateFrom(String? raw) {
  switch ((raw ?? '').toLowerCase()) {
    case 'running':
      return RoundTableState.running;
    case 'settled':
      return RoundTableState.settled;
    case 'failed':
      return RoundTableState.failed;
    case 'exported':
      return RoundTableState.exported;
    default:
      return RoundTableState.created;
  }
}

List<String> _strings(dynamic raw) =>
    (raw is List ? raw : const []).map((item) => item.toString()).toList();

List<Map<String, dynamic>> _maps(dynamic raw) => (raw is List ? raw : const [])
    .whereType<Map>()
    .map((item) => Map<String, dynamic>.from(item))
    .toList();

int _int(dynamic raw) => int.tryParse(raw?.toString() ?? '') ?? 0;

int? _nullableInt(dynamic raw) => int.tryParse(raw?.toString() ?? '');
