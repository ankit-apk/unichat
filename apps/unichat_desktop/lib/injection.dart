import 'package:get_it/get_it.dart';

import 'core/network/connection_config.dart';
import 'core/network/dio_client.dart';
import 'core/process/unichat_server_process.dart';
import 'core/services/desktop_notifications.dart';
import 'core/services/hotkeys.dart';
import 'core/services/tray_service.dart';
import 'data/datasources/secure_token_store.dart';
import 'data/datasources/unichat_remote_datasource.dart';
import 'data/repositories/auth_repository_impl.dart';
import 'data/repositories/conversation_repository_impl.dart';
import 'data/repositories/git_repository_impl.dart';
import 'data/repositories/permission_repository_impl.dart';
import 'data/repositories/project_repository_impl.dart';
import 'data/repositories/run_repository_impl.dart';
import 'data/repositories/settings_repository_impl.dart';
import 'domain/repositories/auth_repository.dart';
import 'domain/repositories/conversation_repository.dart';
import 'domain/repositories/git_repository.dart';
import 'domain/repositories/permission_repository.dart';
import 'domain/repositories/project_repository.dart';
import 'domain/repositories/run_repository.dart';
import 'domain/repositories/settings_repository.dart';
import 'domain/usecases/apply_run.dart';
import 'domain/usecases/cancel_run.dart';
import 'domain/usecases/connect_server.dart';
import 'domain/usecases/create_conversation.dart';
import 'domain/usecases/get_run_diff.dart';
import 'domain/usecases/get_settings.dart';
import 'domain/usecases/get_timeline.dart';
import 'domain/usecases/list_conversations.dart';
import 'domain/usecases/list_runs.dart';
import 'domain/usecases/pick_project_folder.dart';
import 'domain/usecases/save_settings.dart';
import 'domain/usecases/create_tickets_from_plan.dart';
import 'domain/usecases/review_run_response.dart';
import 'domain/usecases/start_run.dart';
import 'presentation/bloc/chat/chat_cubit.dart';
import 'presentation/bloc/connection/connection_cubit.dart';
import 'presentation/bloc/conversations/conversations_cubit.dart';
import 'presentation/bloc/diff/diff_cubit.dart';
import 'presentation/bloc/git/git_cubit.dart';
import 'presentation/bloc/permission/permission_cubit.dart';
import 'presentation/bloc/run/run_cubit.dart';
import 'presentation/bloc/settings/settings_cubit.dart';
import 'presentation/bloc/round_table/round_table_cubit.dart';
import 'presentation/bloc/theme/theme_cubit.dart';
import 'presentation/bloc/tickets/tickets_cubit.dart';

/// Global service locator (alias: [getIt]).
final GetIt sl = GetIt.instance;
final GetIt getIt = sl;

/// Register Dio client, repositories, use cases, and presentation cubits.
Future<void> configureDependencies({
  ConnectionConfig? config,
  UnichatServerProcess? serverProcess,
}) async {
  if (sl.isRegistered<DioClient>()) {
    await sl.reset();
  }

  final tokenStore = SecureTokenStore();
  sl.registerSingleton<SecureTokenStore>(tokenStore);

  // Load API token from secure storage before building Dio / cubits.
  // Fail-open: Keychain entitlement issues must not block app startup.
  String savedToken = '';
  try {
    savedToken = (await tokenStore.getToken())?.trim() ?? '';
  } catch (_) {
    savedToken = '';
  }
  final base = config ?? const ConnectionConfig();
  final connection = base.apiToken.isNotEmpty
      ? base
      : base.copyWith(apiToken: savedToken);

  if (serverProcess != null) {
    sl.registerSingleton<UnichatServerProcess>(serverProcess);
  } else {
    sl.registerLazySingleton<UnichatServerProcess>(UnichatServerProcess.new);
  }

  // Desktop services (safe no-ops / unsupported on web).
  sl.registerLazySingleton<DesktopNotifications>(DesktopNotifications.desktop);
  sl.registerLazySingleton<TrayService>(TrayService.new);
  sl.registerLazySingleton<HotkeysService>(HotkeysService.new);

  sl.registerLazySingleton<DioClient>(() => DioClient(config: connection));

  sl.registerLazySingleton<UnichatRemoteDatasource>(
    () => UnichatRemoteDatasource(sl<DioClient>()),
  );

  sl.registerLazySingleton<AuthRepository>(
    () => AuthRepositoryImpl(
      sl<DioClient>(),
      sl<UnichatRemoteDatasource>(),
      sl<SecureTokenStore>(),
    ),
  );

  sl.registerLazySingleton<ConversationRepository>(
    () => ConversationRepositoryImpl(sl<UnichatRemoteDatasource>()),
  );

  sl.registerLazySingleton<SettingsRepository>(
    () => SettingsRepositoryImpl(sl<UnichatRemoteDatasource>()),
  );

  sl.registerLazySingleton<ProjectRepository>(ProjectRepositoryImpl.new);

  sl.registerLazySingleton<RunRepository>(
    () => RunRepositoryImpl(sl<UnichatRemoteDatasource>()),
  );

  sl.registerLazySingleton<GitRepository>(
    () => GitRepositoryImpl(sl<UnichatRemoteDatasource>()),
  );

  sl.registerLazySingleton<PermissionRepository>(
    () => PermissionRepositoryImpl(sl<UnichatRemoteDatasource>()),
  );

  // Use cases
  sl.registerLazySingleton(() => ConnectServer(sl()));
  sl.registerLazySingleton(() => ListConversations(sl()));
  sl.registerLazySingleton(() => CreateConversation(sl()));
  sl.registerLazySingleton(() => GetTimeline(sl()));
  sl.registerLazySingleton(() => GetSettings(sl()));
  sl.registerLazySingleton(() => SaveSettings(sl()));
  sl.registerLazySingleton(PickProjectFolder.new);
  sl.registerLazySingleton(() => StartRun(sl()));
  sl.registerLazySingleton(() => ReviewRunResponse(sl()));
  sl.registerLazySingleton(() => CreateTicketsFromPlan(sl()));
  sl.registerLazySingleton(() => ListRuns(sl()));
  sl.registerLazySingleton(() => ApplyRun(sl()));
  sl.registerLazySingleton(() => CancelRun(sl()));
  sl.registerLazySingleton(() => GetRunDiff(sl()));

  // Cubits (app-scoped)
  sl.registerLazySingleton(ThemeCubit.new);
  sl.registerLazySingleton(
    () => ConnectionCubit(
      sl<ConnectServer>(),
      sl<DioClient>(),
      serverProcess: sl<UnichatServerProcess>(),
    ),
  );
  sl.registerLazySingleton(
    () => ConversationsCubit(sl<ListConversations>(), sl<CreateConversation>()),
  );
  sl.registerLazySingleton(
    () => SettingsCubit(
      sl<GetSettings>(),
      sl<SaveSettings>(),
      sl<DioClient>(),
      sl<SecureTokenStore>(),
      sl<ProjectRepository>(),
      sl<PickProjectFolder>(),
    ),
  );
  sl.registerLazySingleton(
    () => PermissionCubit(
      sl<PermissionRepository>(),
      notifications: sl<DesktopNotifications>(),
    ),
  );
  sl.registerLazySingleton(
    () => RunCubit(
      sl<ApplyRun>(),
      sl<CancelRun>(),
      notifications: sl<DesktopNotifications>(),
    ),
  );
  sl.registerLazySingleton(() => GitCubit(sl<GitRepository>()));
  sl.registerLazySingleton(
    () => TicketsCubit(
      sl<ConversationRepository>(),
      sl<StartRun>(),
      sl<RunCubit>(),
      sl<SettingsCubit>(),
    ),
  );
  sl.registerLazySingleton(
    () => ChatCubit(
      sl<GetTimeline>(),
      sl<StartRun>(),
      sl<ReviewRunResponse>(),
      sl<CreateTicketsFromPlan>(),
      sl<ListRuns>(),
      sl<RunCubit>(),
      sl<SettingsCubit>(),
      sl<PermissionCubit>(),
      sl<TicketsCubit>(),
    ),
  );
  // Factory: each Diff Inspector opens a fresh cubit.
  sl.registerFactory(() => DiffCubit(sl<GetRunDiff>(), sl<ApplyRun>()));
  // Factory: each Round table visit gets a fresh cubit.
  sl.registerFactory(() => RoundTableCubit(sl<UnichatRemoteDatasource>()));
}
