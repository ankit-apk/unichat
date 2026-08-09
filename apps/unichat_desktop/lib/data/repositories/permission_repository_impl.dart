import '../../core/utils/result.dart';
import '../../domain/entities/permission.dart';
import '../../domain/repositories/permission_repository.dart';
import '../datasources/error_mapper.dart';
import '../datasources/unichat_remote_datasource.dart';

class PermissionRepositoryImpl implements PermissionRepository {
  PermissionRepositoryImpl(this._remote);

  final UnichatRemoteDatasource _remote;

  @override
  Future<Result<List<PermissionRequestEntity>>> listPending({
    String? conversationId,
  }) async {
    try {
      final json = await _remote.listPermissions(
        conversationId: conversationId,
      );
      final pending = json['pending'];
      final out = <PermissionRequestEntity>[];
      if (pending is List) {
        for (final item in pending) {
          if (item is Map) {
            out.add(
              PermissionRequestEntity.fromJson(
                Map<String, dynamic>.from(item),
              ),
            );
          }
        }
      }
      return Success(out);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }

  @override
  Future<Result<void>> resolve(String id, String optionId) async {
    try {
      await _remote.resolvePermission(id, optionId);
      return const Success(null);
    } catch (e) {
      return Err(mapAnyError(e));
    }
  }
}
