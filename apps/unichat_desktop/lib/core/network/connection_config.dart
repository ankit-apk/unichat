import 'package:equatable/equatable.dart';
import '../constants/api_constants.dart';

class ConnectionConfig extends Equatable {
  const ConnectionConfig({
    this.baseUrl = ApiConstants.defaultBaseUrl,
    this.apiToken = '',
  });

  final String baseUrl;
  final String apiToken;

  ConnectionConfig copyWith({String? baseUrl, String? apiToken}) {
    return ConnectionConfig(
      baseUrl: baseUrl ?? this.baseUrl,
      apiToken: apiToken ?? this.apiToken,
    );
  }

  @override
  List<Object?> get props => [baseUrl, apiToken];
}
