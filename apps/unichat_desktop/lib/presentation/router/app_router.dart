import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../injection.dart';
import '../bloc/diff/diff_cubit.dart';
import '../bloc/round_table/round_table_cubit.dart';
import '../pages/diff_page.dart';
import '../pages/home_page.dart';
import '../pages/round_table_page.dart';
import '../pages/settings_page.dart';
import '../pages/tickets_page.dart';

/// Root navigator key — used by desktop hotkeys / tray to open routes/dialogs.
final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>();

final appRouter = GoRouter(
  navigatorKey: rootNavigatorKey,
  initialLocation: '/',
  routes: [
    GoRoute(
      path: '/',
      name: 'home',
      builder: (context, state) => const HomePage(),
      routes: [
        GoRoute(
          path: 'settings',
          name: 'settings',
          builder: (context, state) => SettingsPage(
            initialSection: state.uri.queryParameters['section'],
          ),
        ),
        GoRoute(
          path: 'tickets',
          name: 'tickets',
          builder: (context, state) => const TicketsPage(),
        ),
        GoRoute(
          path: 'round-table',
          name: 'round-table',
          builder: (context, state) {
            return BlocProvider(
              create: (_) => getIt<RoundTableCubit>(),
              child: const RoundTablePage(),
            );
          },
        ),
        GoRoute(
          path: 'diff/:runId',
          name: 'diff',
          builder: (context, state) {
            final runId = state.pathParameters['runId'] ?? '';
            final folder = state.uri.queryParameters['folder'];
            return BlocProvider(
              create: (_) => getIt<DiffCubit>(),
              child: DiffPage(
                runId: runId,
                projectFolder: folder,
              ),
            );
          },
        ),
      ],
    ),
  ],
);

/// Navigate to Diff Inspector for [runId], optionally scoping Open-in-OS.
void pushDiffInspector(
  BuildContext context, {
  required String runId,
  String? folder,
}) {
  final q = (folder != null && folder.isNotEmpty)
      ? '?folder=${Uri.encodeComponent(folder)}'
      : '';
  context.push('/diff/${Uri.encodeComponent(runId)}$q');
}

/// Hotkey-safe navigation when only [rootNavigatorKey] is available.
void pushDiffInspectorFromRoot({
  required String runId,
  String? folder,
}) {
  final q = (folder != null && folder.isNotEmpty)
      ? '?folder=${Uri.encodeComponent(folder)}'
      : '';
  appRouter.push('/diff/${Uri.encodeComponent(runId)}$q');
}
