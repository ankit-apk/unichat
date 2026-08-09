import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/network/connection_config.dart';
import '../../../core/network/dio_client.dart';
import '../../../core/process/unichat_server_process.dart';
import '../../../domain/usecases/connect_server.dart';

class ServerConnectionState extends Equatable {
  const ServerConnectionState({
    this.baseUrl = '',
    this.token = '',
    this.connected = false,
    this.connecting = false,
    this.startingServer = false,
    this.serverManaged = false,
    this.statusMessage,
    this.error,
  });

  final String baseUrl;
  final String token;
  final bool connected;
  final bool connecting;
  final bool startingServer;
  final bool serverManaged;
  final String? statusMessage;
  final String? error;

  ServerConnectionState copyWith({
    String? baseUrl,
    String? token,
    bool? connected,
    bool? connecting,
    bool? startingServer,
    bool? serverManaged,
    String? statusMessage,
    String? error,
    bool clearError = false,
    bool clearStatus = false,
  }) {
    return ServerConnectionState(
      baseUrl: baseUrl ?? this.baseUrl,
      token: token ?? this.token,
      connected: connected ?? this.connected,
      connecting: connecting ?? this.connecting,
      startingServer: startingServer ?? this.startingServer,
      serverManaged: serverManaged ?? this.serverManaged,
      statusMessage:
          clearStatus ? null : (statusMessage ?? this.statusMessage),
      error: clearError ? null : (error ?? this.error),
    );
  }

  @override
  List<Object?> get props => [
        baseUrl,
        token,
        connected,
        connecting,
        startingServer,
        serverManaged,
        statusMessage,
        error,
      ];
}

class ConnectionCubit extends Cubit<ServerConnectionState> {
  ConnectionCubit(
    this._connectServer,
    this._dio, {
    UnichatServerProcess? serverProcess,
  })  : _server = serverProcess,
        super(
          ServerConnectionState(
            baseUrl: _dio.config.baseUrl,
            token: _dio.config.apiToken,
          ),
        );

  final ConnectServer _connectServer;
  final DioClient _dio;
  final UnichatServerProcess? _server;

  void setBaseUrl(String value) {
    emit(state.copyWith(baseUrl: value, connected: false, clearError: true));
  }

  void setToken(String value) {
    emit(state.copyWith(token: value, connected: false, clearError: true));
  }

  /// Start embedded UniChat server (if needed), then authenticate/connect.
  Future<void> bootstrap() async {
    emit(
      state.copyWith(
        connecting: true,
        startingServer: true,
        statusMessage: 'Starting UniChat server…',
        clearError: true,
      ),
    );

    try {
      final server = _server;
      if (server != null) {
        await server.ensureRunning();
        final url = server.baseUrl;
        _dio.updateConfig(
          ConnectionConfig(baseUrl: url, apiToken: state.token),
        );
        emit(
          state.copyWith(
            baseUrl: url,
            startingServer: false,
            serverManaged: server.isManaged,
            statusMessage: server.isManaged
                ? 'Server started on port ${server.port}'
                : 'Using existing server on port ${server.port}',
          ),
        );
        await connect(baseUrl: url);
      } else {
        emit(state.copyWith(startingServer: false));
        await connect();
      }
    } catch (e) {
      emit(
        state.copyWith(
          connecting: false,
          startingServer: false,
          connected: false,
          error: e.toString(),
          clearStatus: true,
        ),
      );
    }
  }

  Future<void> connect({String? baseUrl, String? token}) async {
    final url = baseUrl ?? state.baseUrl;
    final t = token ?? state.token;
    emit(
      state.copyWith(
        baseUrl: url,
        token: t,
        connecting: true,
        startingServer: false,
        statusMessage: 'Connecting…',
        clearError: true,
      ),
    );

    _dio.updateConfig(ConnectionConfig(baseUrl: url, apiToken: t));

    final result = await _connectServer(
      ConnectServerParams(baseUrl: url, apiToken: t),
    );
    result.fold(
      (f) => emit(
        state.copyWith(
          connecting: false,
          connected: false,
          error: f.message,
          clearStatus: true,
        ),
      ),
      (status) => emit(
        state.copyWith(
          connecting: false,
          connected: status.isHealthy,
          baseUrl: status.baseUrl.isNotEmpty ? status.baseUrl : url,
          token: _dio.config.apiToken,
          error: status.isHealthy ? null : 'Server unhealthy',
          clearError: status.isHealthy,
          statusMessage: status.isHealthy ? 'Connected' : null,
          clearStatus: !status.isHealthy,
        ),
      ),
    );
  }

  Future<void> shutdownEmbeddedServer() async {
    await _server?.stop();
    emit(state.copyWith(serverManaged: false, connected: false));
  }
}
