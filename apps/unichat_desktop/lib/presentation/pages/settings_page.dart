import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../domain/usecases/recipe_cast_line.dart';
import '../bloc/connection/connection_cubit.dart';
import '../bloc/settings/settings_cubit.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key});

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  late final TextEditingController _baseUrl;
  late final TextEditingController _token;
  late final TextEditingController _folder;

  @override
  void initState() {
    super.initState();
    final s = context.read<SettingsCubit>().state;
    _baseUrl = TextEditingController(text: s.baseUrl);
    _token = TextEditingController(text: s.token);
    _folder = TextEditingController(text: s.settings.defaultFolder);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<SettingsCubit>().load();
    });
  }

  @override
  void dispose() {
    _baseUrl.dispose();
    _token.dispose();
    _folder.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Settings'),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: () {
            if (context.canPop()) {
              context.pop();
            } else {
              context.go('/');
            }
          },
        ),
        actions: [
          BlocBuilder<SettingsCubit, SettingsState>(
            builder: (context, state) {
              return Padding(
                padding: const EdgeInsets.only(right: 12),
                child: FilledButton(
                  onPressed: state.saving
                      ? null
                      : () async {
                          final cubit = context.read<SettingsCubit>();
                          cubit.setBaseUrl(_baseUrl.text.trim());
                          cubit.setToken(_token.text.trim());
                          cubit.setDefaultFolder(_folder.text.trim());
                          await cubit.save();
                          if (!context.mounted) return;
                          await context.read<ConnectionCubit>().connect(
                                baseUrl: _baseUrl.text.trim(),
                                token: _token.text.trim(),
                              );
                        },
                  child: Text(state.saving ? 'Saving…' : 'Save'),
                ),
              );
            },
          ),
        ],
      ),
      body: BlocConsumer<SettingsCubit, SettingsState>(
        listener: (context, state) {
          if (state.settings.defaultFolder != _folder.text &&
              !state.saving &&
              !state.loading) {
            _folder.text = state.settings.defaultFolder;
          }
          if (state.baseUrl.isNotEmpty && _baseUrl.text.isEmpty) {
            _baseUrl.text = state.baseUrl;
          }
          // Sync token field when secure store / Dio loads a token.
          if (!state.saving &&
              !state.loading &&
              state.token.isNotEmpty &&
              _token.text.isEmpty) {
            _token.text = state.token;
          }
          if (state.saved) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(content: Text('Settings saved')),
            );
          }
          if (state.error != null) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text(state.error!)),
            );
          }
        },
        builder: (context, state) {
          if (state.loading && state.personas.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          return ListView(
            padding: const EdgeInsets.all(24),
            children: [
              Text('Connection', style: theme.textTheme.titleMedium),
              const SizedBox(height: 12),
              TextField(
                controller: _baseUrl,
                decoration: const InputDecoration(
                  labelText: 'Base URL',
                  hintText: 'http://127.0.0.1:8787',
                ),
                onChanged: context.read<SettingsCubit>().setBaseUrl,
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _token,
                decoration: const InputDecoration(
                  labelText: 'API token',
                  hintText: 'Optional if auth disabled',
                ),
                obscureText: true,
                onChanged: context.read<SettingsCubit>().setToken,
              ),
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: TextField(
                      controller: _folder,
                      decoration: const InputDecoration(
                        labelText: 'Default project folder',
                        hintText: '/absolute/path/to/repo',
                      ),
                      onChanged:
                          context.read<SettingsCubit>().setDefaultFolder,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: OutlinedButton.icon(
                      onPressed: state.saving
                          ? null
                          : () async {
                              final path = await context
                                  .read<SettingsCubit>()
                                  .browseProjectFolder();
                              if (path != null && mounted) {
                                _folder.text = path;
                              }
                            },
                      icon: const Icon(Icons.folder_open, size: 18),
                      label: const Text('Browse…'),
                    ),
                  ),
                ],
              ),
              if (state.recentProjects.isNotEmpty) ...[
                const SizedBox(height: 12),
                Text('Recent projects', style: theme.textTheme.titleSmall),
                const SizedBox(height: 6),
                ...state.recentProjects.map(
                  (p) => ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.history, size: 18),
                    title: Text(
                      p,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall,
                    ),
                    onTap: () async {
                      await context
                          .read<SettingsCubit>()
                          .applyProjectFolder(p);
                      if (mounted) _folder.text = p;
                    },
                  ),
                ),
              ],
              const SizedBox(height: 28),
              Text('Personas', style: theme.textTheme.titleMedium),
              const SizedBox(height: 4),
              Text(
                'Named cast members (read-only list for now).',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurface.withValues(alpha: 0.55),
                ),
              ),
              const SizedBox(height: 12),
              if (state.personas.isEmpty)
                Text(
                  'No personas configured on the server.',
                  style: theme.textTheme.bodySmall,
                )
              else
                ...state.personas.map(
                  (p) => Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      title: Text(p.name),
                      subtitle: Text(
                        [
                          if (p.agentId.isNotEmpty) 'CLI: ${p.agentId}',
                          p.isReadOnly ? 'read-only' : 'read-write hint',
                        ].join(' · '),
                      ),
                      trailing: p.systemPrompt.isNotEmpty
                          ? Tooltip(
                              message: p.systemPrompt,
                              child: const Icon(Icons.info_outline, size: 18),
                            )
                          : null,
                    ),
                  ),
                ),
              const SizedBox(height: 28),
              Text('Team recipes', style: theme.textTheme.titleMedium),
              const SizedBox(height: 4),
              Text(
                'Optional cast for one message. Mode value remains workflow.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurface.withValues(alpha: 0.55),
                ),
              ),
              const SizedBox(height: 12),
              if (state.workflows.isEmpty)
                Text(
                  'No team recipes yet. Create them in the web UI or via API.',
                  style: theme.textTheme.bodySmall,
                )
              else
                ...state.workflows.map((w) {
                  final cast = recipeCastLine(w, state.personas);
                  return Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      title: Text(w.name),
                      subtitle: Text(
                        cast,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  );
                }),
            ],
          );
        },
      ),
    );
  }
}
