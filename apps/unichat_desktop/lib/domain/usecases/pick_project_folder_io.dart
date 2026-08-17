import 'dart:io';

import 'package:file_selector/file_selector.dart';

import '../../core/error/failures.dart';
import '../../core/utils/result.dart';

/// Native OS folder picker. Success value is absolute path, or `null` if cancelled.
class PickProjectFolder {
  const PickProjectFolder();

  Future<Result<String?>> call() async {
    try {
      final path = await getDirectoryPath(confirmButtonText: 'Choose project');
      if (path != null && path.trim().isNotEmpty) {
        return Success(_normalize(path));
      }
      return const Success(null);
    } catch (e) {
      if (Platform.isMacOS) {
        try {
          final fallback = await _osascriptChooseFolder();
          return Success(fallback);
        } catch (_) {
          // Keep the original plugin error below.
        }
      }
      return Err(UnexpectedFailure('Folder picker failed: $e'));
    }
  }
}

String _normalize(String path) {
  var out = path.trim();
  if (out.length > 1 && (out.endsWith('/') || out.endsWith('\\'))) {
    out = out.substring(0, out.length - 1);
  }
  return out;
}

/// Last-resort macOS panel when the Flutter plugin is missing or throws.
Future<String?> _osascriptChooseFolder() async {
  final result = await Process.run('osascript', [
    '-e',
    'try\nPOSIX path of (choose folder with prompt "Choose a UniChat project folder")\non error number -128\nreturn ""\nend try',
  ]);
  if (result.exitCode != 0) {
    throw Exception((result.stderr as String).trim());
  }
  final out = (result.stdout as String).trim();
  if (out.isEmpty) return null;
  return _normalize(out);
}
