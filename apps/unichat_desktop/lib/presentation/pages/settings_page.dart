import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/app_theme.dart';
import '../bloc/connection/connection_cubit.dart';
import '../bloc/settings/settings_cubit.dart';
import '../widgets/settings/agents_section.dart';
import '../widgets/settings/connection_section.dart';
import '../widgets/settings/general_section.dart';
import '../widgets/settings/personas_section.dart';
import '../widgets/settings/pipeline_section.dart';
import '../widgets/settings/recipes_section.dart';
import '../widgets/settings/settings_section_id.dart';
import '../widgets/settings/workspace_section.dart';
import '../widgets/uni_logo.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key, this.initialSection});

  /// Optional deep-link section (`personas`, `workflows`, …).
  final String? initialSection;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  @override
  void initState() {
    super.initState();
    final section = SettingsSectionIdX.parse(widget.initialSection);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final cubit = context.read<SettingsCubit>();
      cubit.setSection(section);
      cubit.load(section: section);
    });
  }

  Future<void> _save(BuildContext context) async {
    final cubit = context.read<SettingsCubit>();
    await cubit.save();
    if (!context.mounted) return;
    final st = cubit.state;
    if (st.error == null && st.saved) {
      await context.read<ConnectionCubit>().connect(
            baseUrl: st.baseUrl,
            token: st.token,
          );
    }
  }

  IconData _iconFor(SettingsSectionId id) {
    switch (id) {
      case SettingsSectionId.general:
        return Icons.tune;
      case SettingsSectionId.connection:
        return Icons.link;
      case SettingsSectionId.agents:
        return Icons.smart_toy_outlined;
      case SettingsSectionId.pipeline:
        return Icons.account_tree_outlined;
      case SettingsSectionId.personas:
        return Icons.groups_outlined;
      case SettingsSectionId.workflows:
        return Icons.schema_outlined;
      case SettingsSectionId.workspace:
        return Icons.folder_special_outlined;
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pal = theme.extension<UniPalette>();

    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.keyS, meta: true): () {
          _save(context);
        },
        const SingleActivator(LogicalKeyboardKey.keyS, control: true): () {
          _save(context);
        },
      },
      child: Focus(
        autofocus: true,
        child: Scaffold(
          body: BlocConsumer<SettingsCubit, SettingsState>(
            listenWhen: (a, b) =>
                a.saved != b.saved || a.error != b.error,
            listener: (context, state) {
              if (state.saved) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('Settings saved')),
                );
              }
              if (state.error != null) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(state.error!),
                    backgroundColor: theme.colorScheme.error,
                  ),
                );
              }
            },
            builder: (context, state) {
              if (state.loading &&
                  state.personas.isEmpty &&
                  state.workflows.isEmpty &&
                  state.settings.agents.isEmpty) {
                return const Center(child: CircularProgressIndicator());
              }

              final section = state.section;
              return Column(
                children: [
                  // Top bar
                  Material(
                    color: pal?.bgElevated ?? theme.colorScheme.surface,
                    child: SafeArea(
                      bottom: false,
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(8, 4, 12, 4),
                        child: Row(
                          children: [
                            IconButton(
                              icon: const Icon(Icons.arrow_back),
                              tooltip: 'Back to chat',
                              onPressed: () {
                                if (state.dirty) {
                                  _confirmLeave(context);
                                } else if (context.canPop()) {
                                  context.pop();
                                } else {
                                  context.go('/');
                                }
                              },
                            ),
                            const SizedBox(width: 4),
                            const UniLogo(size: 22),
                            const SizedBox(width: 10),
                            Text('Settings', style: theme.textTheme.titleLarge),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(
                                section.subtitle,
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: pal?.mutedStrong,
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            if (state.dirty)
                              Padding(
                                padding: const EdgeInsets.only(right: 12),
                                child: Text(
                                  'Unsaved changes',
                                  style: theme.textTheme.labelMedium?.copyWith(
                                    color: pal?.warning,
                                  ),
                                ),
                              ),
                            if (state.dirty)
                              TextButton(
                                onPressed: state.saving
                                    ? null
                                    : () => context
                                        .read<SettingsCubit>()
                                        .discardChanges(),
                                child: const Text('Discard'),
                              ),
                            const SizedBox(width: 8),
                            FilledButton(
                              onPressed: state.saving
                                  ? null
                                  : () => _save(context),
                              child: Text(
                                state.saving ? 'Saving…' : 'Save changes',
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  Divider(height: 1, color: pal?.border),
                  Expanded(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        // Nav rail
                        Material(
                          color: pal?.panelSoft ??
                              theme.colorScheme.surfaceContainerLow,
                          child: SizedBox(
                            width: 200,
                            child: ListView(
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              children: [
                                for (final id in SettingsSectionIdX.visible)
                                  _NavTile(
                                    icon: _iconFor(id),
                                    label: id.label,
                                    selected: section == id,
                                    onTap: () => context
                                        .read<SettingsCubit>()
                                        .setSection(id),
                                  ),
                              ],
                            ),
                          ),
                        ),
                        VerticalDivider(width: 1, color: pal?.border),
                        // Content
                        Expanded(
                          child: ColoredBox(
                            color: pal?.bg ?? theme.colorScheme.surface,
                            child: _sectionBody(section),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _sectionBody(SettingsSectionId section) {
    switch (section) {
      case SettingsSectionId.general:
        return const GeneralSection();
      case SettingsSectionId.connection:
        return const ConnectionSection();
      case SettingsSectionId.agents:
        return const AgentsSection();
      case SettingsSectionId.pipeline:
        return const PipelineSection();
      case SettingsSectionId.personas:
        return const PersonasSection();
      case SettingsSectionId.workflows:
        return const RecipesSection();
      case SettingsSectionId.workspace:
        return const WorkspaceSection();
    }
  }

  Future<void> _confirmLeave(BuildContext context) async {
    final leave = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Unsaved changes'),
        content: const Text(
          'You have unsaved settings. Leave without saving?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Stay'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Leave'),
          ),
        ],
      ),
    );
    if (leave == true && context.mounted) {
      await context.read<SettingsCubit>().discardChanges();
      if (context.mounted) {
        if (context.canPop()) {
          context.pop();
        } else {
          context.go('/');
        }
      }
    }
  }
}

class _NavTile extends StatelessWidget {
  const _NavTile({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pal = theme.extension<UniPalette>();
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      child: Material(
        color: selected
            ? (pal?.accentSoft ?? theme.colorScheme.primaryContainer)
            : Colors.transparent,
        borderRadius: BorderRadius.circular(8),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(8),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Row(
              children: [
                Icon(
                  icon,
                  size: 20,
                  color: selected
                      ? (pal?.accent ?? theme.colorScheme.primary)
                      : (pal?.mutedStrong ?? theme.iconTheme.color),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    label,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      fontWeight:
                          selected ? FontWeight.w600 : FontWeight.w400,
                      color: selected
                          ? (pal?.text ?? theme.colorScheme.onSurface)
                          : (pal?.textSoft ?? theme.colorScheme.onSurface),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
