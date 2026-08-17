import '../../core/error/failures.dart';
import '../../core/utils/result.dart';

/// Native OS folder picker. Success value is absolute path, or `null` if cancelled.
class PickProjectFolder {
  const PickProjectFolder();

  Future<Result<String?>> call() async {
    return const Err(
      UnexpectedFailure('Folder picker is only available in the desktop app.'),
    );
  }
}
