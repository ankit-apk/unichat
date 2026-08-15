/// UniChat server defaults. Override via [ConnectionConfig].
abstract final class ApiConstants {
  static const defaultBaseUrl = 'http://127.0.0.1:8787';
  static const healthPath = '/api/health';
  static const authStatusPath = '/api/auth/status';
  static const settingsPath = '/api/settings';
  static const conversationsPath = '/api/conversations';
  static const runsPath = '/api/runs';
  static const gitStatusPath = '/api/git/status';
  static const agentContextPath = '/api/agent-context';
  static const roundTablesPath = '/api/round-tables';
  static const connectTimeout = Duration(seconds: 15);
  static const receiveTimeout = Duration(minutes: 30);
}
