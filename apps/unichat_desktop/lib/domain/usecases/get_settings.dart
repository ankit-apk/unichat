import '../../core/utils/result.dart';
import '../entities/settings.dart';
import '../repositories/settings_repository.dart';

class GetSettings {
  const GetSettings(this._repo);

  final SettingsRepository _repo;

  Future<Result<AppSettingsEntity>> call() => _repo.getSettings();
}
