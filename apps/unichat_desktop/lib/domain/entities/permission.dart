import 'package:equatable/equatable.dart';

class PermissionOptionEntity extends Equatable {
  const PermissionOptionEntity({
    required this.optionId,
    required this.name,
    this.kind,
  });

  final String optionId;
  final String name;
  final String? kind;

  factory PermissionOptionEntity.fromJson(Map<String, dynamic> json) {
    return PermissionOptionEntity(
      optionId: json['optionId']?.toString() ??
          json['id']?.toString() ??
          '',
      name: json['name']?.toString() ??
          json['title']?.toString() ??
          json['optionId']?.toString() ??
          'Option',
      kind: json['kind']?.toString(),
    );
  }

  @override
  List<Object?> get props => [optionId, name, kind];
}

class PermissionRequestEntity extends Equatable {
  const PermissionRequestEntity({
    required this.id,
    required this.title,
    this.detail = '',
    this.options = const [],
    this.conversationId,
    this.runId,
    this.raw = const {},
  });

  final String id;
  final String title;
  final String detail;
  final List<PermissionOptionEntity> options;
  final String? conversationId;
  final String? runId;
  final Map<String, dynamic> raw;

  factory PermissionRequestEntity.fromJson(Map<String, dynamic> json) {
    final optsRaw = json['options'] ?? json['permissionOptions'];
    final options = <PermissionOptionEntity>[];
    if (optsRaw is List) {
      for (final o in optsRaw) {
        if (o is Map) {
          options.add(
            PermissionOptionEntity.fromJson(Map<String, dynamic>.from(o)),
          );
        }
      }
    }
    // Default allow/deny if server sent unstructured request
    if (options.isEmpty) {
      options.addAll(const [
        PermissionOptionEntity(optionId: 'allow', name: 'Allow'),
        PermissionOptionEntity(optionId: 'deny', name: 'Deny'),
      ]);
    }
    return PermissionRequestEntity(
      id: json['id']?.toString() ??
          json['requestId']?.toString() ??
          'perm-${DateTime.now().microsecondsSinceEpoch}',
      title: json['title']?.toString() ??
          json['toolName']?.toString() ??
          'Permission request',
      detail: json['detail']?.toString() ??
          json['description']?.toString() ??
          json['message']?.toString() ??
          '',
      options: options,
      conversationId: json['conversationId']?.toString(),
      runId: json['runId']?.toString(),
      raw: Map<String, dynamic>.from(json),
    );
  }

  @override
  List<Object?> get props =>
      [id, title, detail, options, conversationId, runId];
}
