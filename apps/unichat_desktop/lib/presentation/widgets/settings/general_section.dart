import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../domain/entities/conversation.dart';
import '../../../domain/entities/settings.dart';
import '../../bloc/settings/settings_cubit.dart';
import 'settings_shared.dart';

class GeneralSection extends StatefulWidget {
  const GeneralSection({super.key});

  @override
  State<GeneralSection> createState() => _GeneralSectionState();
}

class _GeneralSectionState extends State<GeneralSection> {
  late final TextEditingController _folder;
  late final TextEditingController _testCmd;
  String? _boundFolder;
  String? _boundTest;

  @override
  void initState() {
    super.initState();
    final s = context.read<SettingsCubit>().state.settings;
    _folder = TextEditingController(text: s.defaultFolder);
    _testCmd = TextEditingController(text: s.defaultTestCommand);
    _boundFolder = s.defaultFolder;
    _boundTest = s.defaultTestCommand;
  }

  @override
  void dispose() {
    _folder.dispose();
    _testCmd.dispose();
    super.dispose();
  }

  void _syncFromState(AppSettingsEntity s) {
    if (_boundFolder != s.defaultFolder &&
        _folder.text != s.defaultFolder) {
      _folder.text = s.defaultFolder;
      _boundFolder = s.defaultFolder;
    }
    if (_boundTest != s.defaultTestCommand &&
        _testCmd.text != s.defaultTestCommand) {
      _testCmd.text = s.defaultTestCommand;
      _boundTest = s.defaultTestCommand;
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<SettingsCubit, SettingsState>(
      listenWhen: (a, b) => a.settings != b.settings && !b.saving,
      listener: (context, state) => _syncFromState(state.settings),
      builder: (context, state) {
        final s = state.settings;
        final cubit = context.read<SettingsCubit>();
        return SettingsPanel(
          title: 'General',
          description: 'Defaults for new conversations and runs.',
          child: SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SettingsFieldLabel('Default project folder'),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _folder,
                        decoration: const InputDecoration(
                          hintText: '/absolute/path/to/project',
                        ),
                        onChanged: cubit.setDefaultFolder,
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: state.saving
                          ? null
                          : () async {
                              final path = await cubit.browseProjectFolder();
                              if (path != null && mounted) {
                                _folder.text = path;
                                _boundFolder = path;
                              }
                            },
                      icon: const Icon(Icons.folder_open, size: 18),
                      label: const Text('Browse…'),
                    ),
                  ],
                ),
                if (state.recentProjects.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: state.recentProjects.take(6).map((p) {
                      return ActionChip(
                        label: Text(
                          p.split('/').last,
                          overflow: TextOverflow.ellipsis,
                        ),
                        onPressed: () async {
                          await cubit.applyProjectFolder(p);
                          if (mounted) {
                            _folder.text = p;
                            _boundFolder = p;
                          }
                        },
                      );
                    }).toList(),
                  ),
                ],
                const SizedBox(height: 16),
                const SettingsFieldLabel('Default baseline mode'),
                DropdownButtonFormField<BaselineMode>(
                  // ignore: deprecated_member_use
                  value: s.defaultBaselineMode,
                  items: BaselineMode.values
                      .map(
                        (m) => DropdownMenuItem(
                          value: m,
                          child: Text(m.label),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) {
                      cubit.patchPipeline(defaultBaselineMode: v);
                    }
                  },
                ),
                const SizedBox(height: 16),
                const SettingsFieldLabel('Default test command'),
                TextField(
                  controller: _testCmd,
                  decoration: const InputDecoration(
                    hintText: 'npm test (optional)',
                  ),
                  onChanged: (v) =>
                      cubit.patchPipeline(defaultTestCommand: v),
                ),
                const SizedBox(height: 16),
                const SettingsFieldLabel('Default intent'),
                DropdownButtonFormField<ConversationMode>(
                  // ignore: deprecated_member_use
                  value: s.defaultMode.canonical,
                  items: const [
                    ConversationMode.auto,
                    ConversationMode.ask,
                    ConversationMode.execute,
                    ConversationMode.plan,
                    ConversationMode.tickets,
                  ]
                      .map(
                        (m) => DropdownMenuItem(
                          value: m,
                          child: Text(_modeLabel(m)),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) cubit.patchPipeline(defaultMode: v);
                  },
                ),
                const SizedBox(height: 12),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Auto-apply when gates pass'),
                  value: s.autoApply,
                  onChanged: (v) => cubit.patchPipeline(autoApply: v),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  String _modeLabel(ConversationMode m) {
    switch (m) {
      case ConversationMode.auto:
        return 'Auto';
      case ConversationMode.ask:
        return 'Ask (read-only)';
      case ConversationMode.execute:
        return 'Execute';
      case ConversationMode.plan:
        return 'Plan';
      case ConversationMode.tickets:
        return 'Tickets';
      default:
        return m.name;
    }
  }
}
