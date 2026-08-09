import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'core/process/unichat_server_process.dart';
import 'core/theme/app_theme.dart';
import 'injection.dart';
import 'presentation/bloc/chat/chat_cubit.dart';
import 'presentation/bloc/connection/connection_cubit.dart';
import 'presentation/bloc/conversations/conversations_cubit.dart';
import 'presentation/bloc/git/git_cubit.dart';
import 'presentation/bloc/permission/permission_cubit.dart';
import 'presentation/bloc/run/run_cubit.dart';
import 'presentation/bloc/settings/settings_cubit.dart';
import 'presentation/bloc/theme/theme_cubit.dart';
import 'presentation/bloc/tickets/tickets_cubit.dart';
import 'presentation/router/app_router.dart';

class UniChatApp extends StatefulWidget {
  const UniChatApp({super.key, required this.serverProcess});

  final UnichatServerProcess serverProcess;

  @override
  State<UniChatApp> createState() => _UniChatAppState();
}

class _UniChatAppState extends State<UniChatApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    getIt<ThemeCubit>().load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaitedStop();
    super.dispose();
  }

  void unawaitedStop() {
    widget.serverProcess.stop();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.detached) {
      unawaitedStop();
    }
  }

  @override
  Widget build(BuildContext context) {
    return MultiBlocProvider(
      providers: [
        BlocProvider.value(value: getIt<ThemeCubit>()),
        BlocProvider.value(value: getIt<ConnectionCubit>()),
        BlocProvider.value(value: getIt<ConversationsCubit>()),
        BlocProvider.value(value: getIt<SettingsCubit>()),
        BlocProvider.value(value: getIt<RunCubit>()),
        BlocProvider.value(value: getIt<PermissionCubit>()),
        BlocProvider.value(value: getIt<ChatCubit>()),
        BlocProvider.value(value: getIt<GitCubit>()),
        BlocProvider.value(value: getIt<TicketsCubit>()),
      ],
      child: BlocBuilder<ThemeCubit, ThemeState>(
        builder: (context, themeState) {
          return MaterialApp.router(
            title: 'UniChat',
            debugShowCheckedModeBanner: false,
            theme: AppTheme.light,
            darkTheme: AppTheme.dark,
            themeMode: themeState.mode,
            routerConfig: appRouter,
          );
        },
      ),
    );
  }
}
