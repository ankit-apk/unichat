import '../../core/utils/result.dart';
import '../repositories/auth_repository.dart';

class ConnectServerParams {
  const ConnectServerParams({
    this.baseUrl,
    this.apiToken,
  });

  final String? baseUrl;
  final String? apiToken;
}

class ConnectServer {
  const ConnectServer(this._repo);

  final AuthRepository _repo;

  /// Health check + auth status (and optional token bootstrap).
  Future<Result<ConnectionStatus>> call([ConnectServerParams? params]) =>
      _repo.connect(
        baseUrl: params?.baseUrl,
        apiToken: params?.apiToken,
      );
}
