import '../../core/utils/result.dart';
import '../entities/settings.dart';

/// Port for GET/PATCH /api/settings.
abstract class SettingsRepository {
  Future<Result<AppSettingsEntity>> getSettings();

  Future<Result<AppSettingsEntity>> saveSettings(AppSettingsEntity settings);
}
