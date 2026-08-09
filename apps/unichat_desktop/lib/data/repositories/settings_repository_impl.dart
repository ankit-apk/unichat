import '../../core/utils/result.dart';
import '../../domain/entities/settings.dart';
import '../../domain/repositories/settings_repository.dart';
import '../datasources/error_mapper.dart';
import '../datasources/unichat_remote_datasource.dart';
import '../models/settings_model.dart';

class SettingsRepositoryImpl implements SettingsRepository {
  SettingsRepositoryImpl(this._remote);

  final UnichatRemoteDatasource _remote;

  @override
  Future<Result<AppSettingsEntity>> getSettings() async {
    try {
      final json = await _remote.getSettings();
      return Success(SettingsModel.fromJson(json).toEntity());
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<AppSettingsEntity>> saveSettings(
    AppSettingsEntity settings,
  ) async {
    try {
      final model = SettingsModel(
        pipeline: const {},
        agents: const [],
        updatedAt: '',
      );
      final json = await _remote.patchSettings(model.toPatchBody(settings));
      return Success(SettingsModel.fromJson(json).toEntity());
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }
}
