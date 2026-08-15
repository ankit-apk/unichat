/// Settings navigation sections (desktop shell).
enum SettingsSectionId {
  general,
  connection,
  agents,
  pipeline,
  personas,
  workflows,
  workspace,
}

extension SettingsSectionIdX on SettingsSectionId {
  static const List<SettingsSectionId> visible = [
    SettingsSectionId.general,
    SettingsSectionId.connection,
    SettingsSectionId.agents,
    SettingsSectionId.pipeline,
    SettingsSectionId.workspace,
  ];

  String get label {
    switch (this) {
      case SettingsSectionId.general:
        return 'General';
      case SettingsSectionId.connection:
        return 'Connection';
      case SettingsSectionId.agents:
        return 'Agents';
      case SettingsSectionId.pipeline:
        return 'Pipeline';
      case SettingsSectionId.personas:
        return 'Personas';
      case SettingsSectionId.workflows:
        return 'Team recipes';
      case SettingsSectionId.workspace:
        return 'Workspace';
    }
  }

  String get subtitle {
    switch (this) {
      case SettingsSectionId.general:
        return 'Defaults for new conversations and runs';
      case SettingsSectionId.connection:
        return 'Server URL, API token, managed process';
      case SettingsSectionId.agents:
        return 'ACP CLIs UniChat can spawn';
      case SettingsSectionId.pipeline:
        return 'Default proposer and reviewer seats';
      case SettingsSectionId.personas:
        return 'Named specialists over a CLI';
      case SettingsSectionId.workflows:
        return 'Team recipes — cast for one message';
      case SettingsSectionId.workspace:
        return 'Isolation and safety defaults';
    }
  }

  String get iconName {
    switch (this) {
      case SettingsSectionId.general:
        return 'tune';
      case SettingsSectionId.connection:
        return 'link';
      case SettingsSectionId.agents:
        return 'smart_toy';
      case SettingsSectionId.pipeline:
        return 'account_tree';
      case SettingsSectionId.personas:
        return 'groups';
      case SettingsSectionId.workflows:
        return 'schema';
      case SettingsSectionId.workspace:
        return 'folder_special';
    }
  }

  static SettingsSectionId parse(String? raw) {
    switch (raw) {
      case 'connection':
        return SettingsSectionId.connection;
      case 'agents':
        return SettingsSectionId.agents;
      case 'pipeline':
        return SettingsSectionId.pipeline;
      case 'personas':
        return SettingsSectionId.personas;
      case 'workflows':
      case 'recipes':
        return SettingsSectionId.workflows;
      case 'workspace':
        return SettingsSectionId.workspace;
      default:
        return SettingsSectionId.general;
    }
  }
}
