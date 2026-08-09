import '../../core/utils/result.dart';
import '../entities/permission.dart';

/// Port for ACP permission requests pending on the UniChat server.
abstract class PermissionRepository {
  /// List pending permission requests, optionally filtered by conversation.
  Future<Result<List<PermissionRequestEntity>>> listPending({
    String? conversationId,
  });

  /// Resolve a permission request with the chosen option id.
  /// Pass a deny/cancel option id, or `"deny"` when using defaults.
  Future<Result<void>> resolve(String id, String optionId);
}
