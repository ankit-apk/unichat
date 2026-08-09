import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'core/process/unichat_server_process.dart';
import 'core/theme/app_theme.dart';
import 'injection.dart';
import 'presentation/bloc/chat/chat_cubit.dart';
import 'presentation/bloc/connection/connection_cubit.dart';
import 'presentation/bloc/conversations/conversations_cubit.dart';
import 'presentation/bloc/run/run_cubit.dart';
import 'presentation/bloc/settings/settings_cubit.dart';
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
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    // Best-effort; async stop also hooked from signals / willPop.
    unawaitedStop();
    super.dispose();
  }

  void unawaitedStop() {
    widget.serverProcess.stop();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // On desktop, detached is the main "app is quitting" signal.
    if (state == AppLifecycleState.detached) {
      unawaitedStop();
    }
  }

  @override
  Widget build(BuildContext context) {
    return MultiBlocProvider(
      providers: [
        BlocProvider.value(value: getIt<ConnectionCubit>()),
        BlocProvider.value(value: getIt<ConversationsCubit>()),
        BlocProvider.value(value: getIt<SettingsCubit>()),
        BlocProvider.value(value: getIt<RunCubit>()),
        BlocProvider.value(value: getIt<ChatCubit>()),
      ],
      child: MaterialApp.router(
        title: 'UniChat',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.dark,
        themeMode: ThemeMode.dark,
        routerConfig: appRouter,
      ),
    );
  }
}
