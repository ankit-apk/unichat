import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../data/datasources/unichat_remote_datasource.dart';
import '../../../domain/entities/round_table.dart';

class SetupAgentOption {
  const SetupAgentOption({
    required this.id,
    required this.name,
    required this.rolesAllowed,
    this.models = const [],
    this.reasoningLevels = const [],
    this.defaultModel,
    this.defaultReasoning,
  });

  final String id;
  final String name;
  final List<String> rolesAllowed;
  final List<SetupModelOption> models;
  final List<SetupModelOption> reasoningLevels;
  final String? defaultModel;
  final String? defaultReasoning;

  factory SetupAgentOption.fromJson(Map<String, dynamic> j) {
    return SetupAgentOption(
      id: j['id']?.toString() ?? '',
      name: j['name']?.toString() ?? '',
      rolesAllowed: (j['rolesAllowed'] as List? ?? [])
          .map((e) => e.toString())
          .toList(),
      models: (j['models'] as List? ?? [])
          .whereType<Map>()
          .map((e) => SetupModelOption.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      reasoningLevels: (j['reasoningLevels'] as List? ?? [])
          .whereType<Map>()
          .map((e) => SetupModelOption.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      defaultModel: j['defaultModel']?.toString(),
      defaultReasoning: j['defaultReasoning']?.toString(),
    );
  }
}

class SetupModelOption {
  const SetupModelOption({required this.id, required this.name});

  final String id;
  final String name;

  factory SetupModelOption.fromJson(Map<String, dynamic> json) {
    return SetupModelOption(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? json['id']?.toString() ?? '',
    );
  }
}

class SeatDraft extends Equatable {
  const SeatDraft({
    required this.agentId,
    required this.role,
    this.model = '',
    this.reasoning = '',
    this.label = '',
  });

  final String agentId;
  final String role; // proposer | critic
  final String model;
  final String reasoning;
  final String label;

  SeatDraft copyWith({
    String? agentId,
    String? role,
    String? model,
    String? reasoning,
    String? label,
  }) {
    return SeatDraft(
      agentId: agentId ?? this.agentId,
      role: role ?? this.role,
      model: model ?? this.model,
      reasoning: reasoning ?? this.reasoning,
      label: label ?? this.label,
    );
  }

  Map<String, dynamic> toJson() => {
        'agentId': agentId,
        'role': role,
        if (model.trim().isNotEmpty) 'model': model.trim(),
        if (reasoning.trim().isNotEmpty) 'reasoning': reasoning.trim(),
        if (label.trim().isNotEmpty) 'label': label.trim(),
      };

  @override
  List<Object?> get props => [agentId, role, model, reasoning, label];
}

class GroupDraft extends Equatable {
  const GroupDraft({
    required this.name,
    required this.seats,
  });

  final String name;
  final List<SeatDraft> seats;

  GroupDraft copyWith({String? name, List<SeatDraft>? seats}) {
    return GroupDraft(name: name ?? this.name, seats: seats ?? this.seats);
  }

  Map<String, dynamic> toJson() => {
        'name': name,
        'seats': seats.map((s) => s.toJson()).toList(),
      };

  @override
  List<Object?> get props => [name, seats];
}

class RoundTableUiState extends Equatable {
  const RoundTableUiState({
    this.prompt = '',
    this.folder = '',
    this.baselineMode = 'include_local',
    this.agents = const [],
    this.groups = const [],
    this.minGroups = 1,
    this.maxGroups = 6,
    this.setupWarnings = const [],
    this.setupLoaded = false,
    this.room,
    this.events = const [],
    this.running = false,
    this.error,
    this.exportConversationId,
    this.exported = false,
  });

  final String prompt;
  final String folder;
  final String baselineMode;
  final List<SetupAgentOption> agents;
  final List<GroupDraft> groups;
  final int minGroups;
  final int maxGroups;
  final List<String> setupWarnings;
  final bool setupLoaded;
  final RoundTableRoom? room;
  final List<RoundTableEvent> events;
  final bool running;
  final String? error;
  final String? exportConversationId;
  final bool exported;

  bool get canStart {
    if (running) return false;
    if (prompt.trim().isEmpty) return false;
    if (folder.trim().isEmpty) return false;
    if (groups.length < minGroups || groups.length > maxGroups) return false;
    for (final g in groups) {
      if (g.seats.length != 2) return false;
      final roles = g.seats.map((s) => s.role).toSet();
      if (!roles.contains('proposer') || !roles.contains('critic')) {
        return false;
      }
      for (final s in g.seats) {
        if (s.agentId.isEmpty) return false;
      }
    }
    return true;
  }

  /// Agents used more than once (honest multi-session warning).
  List<String> get reusedAgentIds {
    final counts = <String, int>{};
    for (final g in groups) {
      for (final s in g.seats) {
        final key = '${s.agentId}:${s.model.isEmpty ? "default" : s.model}';
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
    return counts.entries
        .where((e) => e.key.isNotEmpty && e.value > 1)
        .map((e) => e.key)
        .toList();
  }

  RoundTableUiState copyWith({
    String? prompt,
    String? folder,
    String? baselineMode,
    List<SetupAgentOption>? agents,
    List<GroupDraft>? groups,
    int? minGroups,
    int? maxGroups,
    List<String>? setupWarnings,
    bool? setupLoaded,
    RoundTableRoom? room,
    List<RoundTableEvent>? events,
    bool? running,
    String? error,
    String? exportConversationId,
    bool? exported,
    bool clearError = false,
    bool clearRoom = false,
  }) {
    return RoundTableUiState(
      prompt: prompt ?? this.prompt,
      folder: folder ?? this.folder,
      baselineMode: baselineMode ?? this.baselineMode,
      agents: agents ?? this.agents,
      groups: groups ?? this.groups,
      minGroups: minGroups ?? this.minGroups,
      maxGroups: maxGroups ?? this.maxGroups,
      setupWarnings: setupWarnings ?? this.setupWarnings,
      setupLoaded: setupLoaded ?? this.setupLoaded,
      room: clearRoom ? null : (room ?? this.room),
      events: events ?? this.events,
      running: running ?? this.running,
      error: clearError ? null : (error ?? this.error),
      exportConversationId:
          exportConversationId ?? this.exportConversationId,
      exported: exported ?? this.exported,
    );
  }

  @override
  List<Object?> get props => [
        prompt,
        folder,
        baselineMode,
        agents,
        groups,
        minGroups,
        maxGroups,
        setupWarnings,
        setupLoaded,
        room,
        events,
        running,
        error,
        exportConversationId,
        exported,
      ];
}

class RoundTableCubit extends Cubit<RoundTableUiState> {
  RoundTableCubit(this._remote) : super(const RoundTableUiState());

  final UnichatRemoteDatasource _remote;
  StreamSubscription? _sub;

  void setPrompt(String v) => emit(state.copyWith(prompt: v, clearError: true));

  void setFolder(String v) => emit(state.copyWith(folder: v, clearError: true));

  void setBaselineMode(String v) =>
      emit(state.copyWith(baselineMode: v, clearError: true));

  void updateSeat(int groupIndex, int seatIndex, SeatDraft seat) {
    if (groupIndex < 0 || groupIndex >= state.groups.length) return;
    final groups = [...state.groups];
    final g = groups[groupIndex];
    final seats = [...g.seats];
    if (seatIndex < 0 || seatIndex >= seats.length) return;
    seats[seatIndex] = seat;
    groups[groupIndex] = g.copyWith(seats: seats);
    emit(state.copyWith(groups: groups, clearError: true));
  }

  void updateGroupName(int groupIndex, String name) {
    if (groupIndex < 0 || groupIndex >= state.groups.length) return;
    final groups = [...state.groups];
    groups[groupIndex] = groups[groupIndex].copyWith(name: name);
    emit(state.copyWith(groups: groups));
  }

  void addGroup() {
    if (state.groups.length >= state.maxGroups) return;
    final groups = [...state.groups];
    final template = groups.isNotEmpty
        ? groups.last
        : _fallbackGroups(state.agents).first;
    groups.add(
      GroupDraft(
        name: 'Group ${groups.length + 1}',
        seats: template.seats
            .map(
              (seat) => seat.copyWith(
                label: '',
              ),
            )
            .toList(),
      ),
    );
    emit(state.copyWith(groups: groups, clearError: true));
  }

  void removeGroup(int index) {
    if (state.groups.length <= state.minGroups) return;
    if (index < 0 || index >= state.groups.length) return;
    final groups = [...state.groups]..removeAt(index);
    emit(state.copyWith(groups: groups, clearError: true));
  }

  void moveGroup(int index, int delta) {
    final target = index + delta;
    if (index < 0 || index >= state.groups.length) return;
    if (target < 0 || target >= state.groups.length) return;
    final groups = [...state.groups];
    final item = groups.removeAt(index);
    groups.insert(target, item);
    emit(state.copyWith(groups: groups, clearError: true));
  }

  Future<void> loadSetup({String? defaultFolder}) async {
    try {
      final json = await _remote.getRoundTableSetupOptions();
      final agents = (json['enabledAgents'] as List? ?? [])
          .whereType<Map>()
          .map((e) => SetupAgentOption.fromJson(Map<String, dynamic>.from(e)))
          .toList();
      final defaults = json['defaults'] as Map? ?? {};
      final limits = json['limits'] as Map? ?? {};
      final baseline =
          defaults['baselineMode']?.toString() ?? 'include_local';
      final rawGroups = defaults['groups'] as List? ?? [];
      final groups = rawGroups.whereType<Map>().map((g) {
        final seats = (g['seats'] as List? ?? []).whereType<Map>().map((s) {
          return SeatDraft(
            agentId: s['agentId']?.toString() ?? '',
            role: s['role']?.toString() ?? 'proposer',
            model: s['model']?.toString() ?? '',
            reasoning: s['reasoning']?.toString() ?? '',
            label: s['label']?.toString() ?? '',
          );
        }).toList();
        return GroupDraft(
          name: g['name']?.toString() ?? 'Group',
          seats: seats,
        );
      }).toList();

      final warnings = (json['warnings'] as List? ?? [])
          .map((e) => e.toString())
          .toList();

      emit(
        state.copyWith(
          agents: agents,
          groups: groups.isNotEmpty
              ? groups
              : _fallbackGroups(agents),
          minGroups:
              int.tryParse(limits['minGroups']?.toString() ?? '') ?? 1,
          maxGroups:
              int.tryParse(limits['maxGroups']?.toString() ?? '') ?? 6,
          baselineMode: baseline,
          setupWarnings: warnings,
          setupLoaded: true,
          folder: defaultFolder?.isNotEmpty == true
              ? defaultFolder!
              : state.folder,
          clearError: true,
        ),
      );
    } catch (e) {
      emit(
        state.copyWith(
          setupLoaded: true,
          error: 'Could not load setup options: $e',
          groups: _fallbackGroups(const []),
        ),
      );
    }
  }

  List<GroupDraft> _fallbackGroups(List<SetupAgentOption> agents) {
    SetupAgentOption? lead;
    SetupAgentOption? critic;
    for (final agent in agents) {
      if (lead == null && agent.rolesAllowed.contains('proposer')) lead = agent;
      if (critic == null && agent.rolesAllowed.contains('critic')) critic = agent;
    }
    lead ??= agents.isNotEmpty ? agents.first : null;
    critic ??= lead;
    SeatDraft seat(SetupAgentOption? agent, String role) => SeatDraft(
          agentId: agent?.id ?? '',
          role: role,
          model: agent?.defaultModel ?? '',
          reasoning: agent?.defaultReasoning ?? '',
          label: agent?.name ?? '',
        );
    return [
      GroupDraft(
        name: 'Discovery pair',
        seats: [
          seat(lead, 'proposer'),
          seat(critic, 'critic'),
        ],
      ),
      GroupDraft(
        name: 'Refinement pair',
        seats: [
          seat(lead, 'proposer'),
          seat(critic, 'critic'),
        ],
      ),
    ];
  }

  Future<void> start() async {
    if (!state.canStart) {
      emit(
        state.copyWith(
          error: state.prompt.trim().isEmpty
              ? 'Enter what the table should plan'
              : state.folder.trim().isEmpty
                  ? 'Choose a project folder'
                  : 'Finish every model pair (one lead + one review partner)',
        ),
      );
      return;
    }

    await _sub?.cancel();
    emit(
      state.copyWith(
        running: true,
        clearError: true,
        events: const [],
        exported: false,
        exportConversationId: null,
        clearRoom: true,
      ),
    );

    try {
      final created = await _remote.createRoundTable({
        'folder': state.folder.trim(),
        'prompt': state.prompt.trim(),
        'baselineMode': state.baselineMode,
        'groups': state.groups.map((g) => g.toJson()).toList(),
      });
      final roomJson = created['room'];
      if (roomJson is! Map) {
        emit(state.copyWith(
          running: false,
          error: 'Invalid create response',
        ));
        return;
      }
      var room = RoundTableRoom.fromJson(Map<String, dynamic>.from(roomJson));
      emit(state.copyWith(room: room));

      _sub = _remote.startRoundTableStream(room.id).listen(
        (line) {
          final type = line['type']?.toString();
          if (type == 'event' && line['event'] is Map) {
            final ev = RoundTableEvent.fromJson(
              Map<String, dynamic>.from(line['event'] as Map),
            );
            emit(
              state.copyWith(
                events: [...state.events, ev],
                room: ev.room ?? state.room,
              ),
            );
          } else if (type == 'done' && line['room'] is Map) {
            room = RoundTableRoom.fromJson(
              Map<String, dynamic>.from(line['room'] as Map),
            );
            emit(state.copyWith(room: room, running: false));
          } else if (type == 'error') {
            emit(
              state.copyWith(
                running: false,
                error: line['error']?.toString() ?? 'Round table failed',
              ),
            );
          }
        },
        onError: (Object e) {
          emit(state.copyWith(running: false, error: e.toString()));
        },
        onDone: () {
          if (state.running) {
            emit(state.copyWith(running: false));
          }
        },
      );
    } catch (e) {
      emit(state.copyWith(running: false, error: e.toString()));
    }
  }

  Future<String?> exportToChat({String? conversationId}) async {
    final room = state.room;
    if (room == null) return null;
    try {
      final res = await _remote.exportRoundTable(
        room.id,
        conversationId: conversationId,
      );
      final cid = res['conversationId']?.toString();
      final roomRaw = res['room'];
      emit(
        state.copyWith(
          exported: true,
          exportConversationId: cid,
          room: roomRaw is Map
              ? RoundTableRoom.fromJson(Map<String, dynamic>.from(roomRaw))
              : state.room,
          clearError: true,
        ),
      );
      return cid;
    } catch (e) {
      emit(state.copyWith(error: e.toString()));
      return null;
    }
  }

  void resetRun() {
    _sub?.cancel();
    emit(
      state.copyWith(
        clearRoom: true,
        events: const [],
        running: false,
        exported: false,
        exportConversationId: null,
        clearError: true,
      ),
    );
  }

  @override
  Future<void> close() {
    _sub?.cancel();
    return super.close();
  }
}
