import 'package:file_picker/file_picker.dart';

import '../../core/error/failures.dart';
import '../../core/utils/result.dart';

/// Native OS folder picker. Success value is absolute path, or `null` if cancelled.
class PickProjectFolder {
  const PickProjectFolder();

  Future<Result<String?>> call() async {
    try {
      // file_picker 3.x: getDirectoryPath has no dialogTitle parameter.
      final path = await FilePicker.platform.getDirectoryPath();
      return Success(path);
    } catch (e) {
      return Err(UnexpectedFailure('Folder picker failed: $e'));
    }
  }
}
