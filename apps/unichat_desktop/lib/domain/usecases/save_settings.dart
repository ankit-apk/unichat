import '../../core/error/failures.dart';
import '../../core/utils/result.dart';
import '../entities/settings.dart';
import '../entities/workflow.dart';
import '../repositories/settings_repository.dart';

class SaveSettings {
  const SaveSettings(this._repo);

  final SettingsRepository _repo;

  /// Saves settings after validating Team Recipes for write+review safety.
  Future<Result<AppSettingsEntity>> call(AppSettingsEntity settings) {
    for (final wf in settings.workflows) {
      final err = workflowSafetyError(wf);
      if (err != null) {
        return Future.value(Err(UnexpectedFailure(err)));
      }
    }
    return _repo.saveSettings(settings);
  }
}
