import 'package:equatable/equatable.dart';

/// Preferred FS posture for orchestration (hint; job may override).
enum PersonaAccess {
  readOnly,
  readWrite,
}

extension PersonaAccessX on PersonaAccess {
  String get apiValue {
    switch (this) {
      case PersonaAccess.readOnly:
        return 'read-only';
      case PersonaAccess.readWrite:
        return 'read-write';
    }
  }

  static PersonaAccess parse(String? raw) {
    switch (raw) {
      case 'read-only':
        return PersonaAccess.readOnly;
      default:
        return PersonaAccess.readWrite;
    }
  }
}

/// Named cast member: display identity + system prompt over a backing ACP agent.
/// Prompt-layer only — not a security boundary.
class PersonaEntity extends Equatable {
  const PersonaEntity({
    required this.id,
    required this.name,
    required this.agentId,
    required this.systemPrompt,
    this.access = PersonaAccess.readWrite,
  });

  final String id;
  final String name;

  /// Agent profile id (e.g. grok, codex).
  final String agentId;
  final String systemPrompt;
  final PersonaAccess access;

  bool get isReadOnly => access == PersonaAccess.readOnly;

  PersonaEntity copyWith({
    String? id,
    String? name,
    String? agentId,
    String? systemPrompt,
    PersonaAccess? access,
  }) {
    return PersonaEntity(
      id: id ?? this.id,
      name: name ?? this.name,
      agentId: agentId ?? this.agentId,
      systemPrompt: systemPrompt ?? this.systemPrompt,
      access: access ?? this.access,
    );
  }

  @override
  List<Object?> get props => [id, name, agentId, systemPrompt, access];
}
