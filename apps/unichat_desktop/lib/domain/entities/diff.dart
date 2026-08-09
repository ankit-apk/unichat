import 'package:equatable/equatable.dart';

enum DiffOp { add, delete, modify, rename }

class FileDiffEntity extends Equatable {
  const FileDiffEntity({
    required this.path,
    required this.op,
    this.fromPath,
    this.beforeText,
    this.afterText,
    this.unified = '',
    this.binary = false,
    this.note,
  });

  final String path;
  final DiffOp op;
  final String? fromPath;
  final String? beforeText;
  final String? afterText;
  final String unified;
  final bool binary;
  final String? note;

  factory FileDiffEntity.fromJson(Map<String, dynamic> json) {
    final op = switch (json['op']?.toString()) {
      'add' => DiffOp.add,
      'delete' => DiffOp.delete,
      'rename' => DiffOp.rename,
      _ => DiffOp.modify,
    };
    return FileDiffEntity(
      path: json['path']?.toString() ?? '',
      op: op,
      fromPath: json['fromPath']?.toString(),
      beforeText: json['beforeText'] as String?,
      afterText: json['afterText'] as String?,
      unified: json['unified']?.toString() ?? '',
      binary: json['binary'] == true,
      note: json['note']?.toString(),
    );
  }

  @override
  List<Object?> get props =>
      [path, op, fromPath, beforeText, afterText, unified, binary, note];
}

class DiffPayloadEntity extends Equatable {
  const DiffPayloadEntity({
    required this.runId,
    required this.baselineId,
    required this.resultTreeId,
    required this.files,
    this.blobRoot,
  });

  final String runId;
  final String baselineId;
  final String resultTreeId;
  final List<FileDiffEntity> files;
  final String? blobRoot;

  factory DiffPayloadEntity.fromJson(Map<String, dynamic> json) {
    final filesRaw = json['files'];
    final files = <FileDiffEntity>[];
    if (filesRaw is List) {
      for (final f in filesRaw) {
        if (f is Map) {
          files.add(FileDiffEntity.fromJson(Map<String, dynamic>.from(f)));
        }
      }
    }
    return DiffPayloadEntity(
      runId: json['runId']?.toString() ?? '',
      baselineId: json['baselineId']?.toString() ?? '',
      resultTreeId: json['resultTreeId']?.toString() ?? '',
      files: files,
      blobRoot: json['blobRoot']?.toString(),
    );
  }

  @override
  List<Object?> get props => [runId, baselineId, resultTreeId, files, blobRoot];
}
