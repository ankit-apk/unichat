import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'core/theme/app_theme.dart';
import 'injection.dart';
import 'presentation/bloc/chat/chat_cubit.dart';
import 'presentation/bloc/connection/connection_cubit.dart';
import 'presentation/bloc/conversations/conversations_cubit.dart';
import 'presentation/bloc/run/run_cubit.dart';
import 'presentation/bloc/settings/settings_cubit.dart';
import 'presentation/router/app_router.dart';

class UniChatApp extends StatelessWidget {
  const UniChatApp({super.key});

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
