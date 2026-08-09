import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/network/connection_config.dart';
import '../../../core/network/dio_client.dart';
import '../../../domain/usecases/connect_server.dart';

class ServerConnectionState extends Equatable {
  const ServerConnectionState({
    this.baseUrl = '',
    this.token = '',
    this.connected = false,
    this.connecting = false,
    this.error,
  });

  final String baseUrl;
  final String token;
  final bool connected;
  final bool connecting;
  final String? error;

  ServerConnectionState copyWith({
    String? baseUrl,
    String? token,
    bool? connected,
    bool? connecting,
    String? error,
    bool clearError = false,
  }) {
    return ServerConnectionState(
      baseUrl: baseUrl ?? this.baseUrl,
      token: token ?? this.token,
      connected: connected ?? this.connected,
      connecting: connecting ?? this.connecting,
      error: clearError ? null : (error ?? this.error),
    );
  }

  @override
  List<Object?> get props => [baseUrl, token, connected, connecting, error];
}

class ConnectionCubit extends Cubit<ServerConnectionState> {
  ConnectionCubit(this._connectServer, this._dio)
      : super(
          ServerConnectionState(
            baseUrl: _dio.config.baseUrl,
            token: _dio.config.apiToken,
          ),
        );

  final ConnectServer _connectServer;
  final DioClient _dio;

  void setBaseUrl(String value) {
    emit(state.copyWith(baseUrl: value, connected: false, clearError: true));
  }

  void setToken(String value) {
    emit(state.copyWith(token: value, connected: false, clearError: true));
  }

  Future<void> connect({String? baseUrl, String? token}) async {
    final url = baseUrl ?? state.baseUrl;
    final t = token ?? state.token;
    emit(
      state.copyWith(
        baseUrl: url,
        token: t,
        connecting: true,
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
        ),
      ),
    );
  }
}
