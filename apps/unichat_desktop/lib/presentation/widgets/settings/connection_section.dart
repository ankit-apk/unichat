import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../bloc/connection/connection_cubit.dart';
import '../../bloc/settings/settings_cubit.dart';
import 'settings_shared.dart';

class ConnectionSection extends StatefulWidget {
  const ConnectionSection({super.key});

  @override
  State<ConnectionSection> createState() => _ConnectionSectionState();
}

class _ConnectionSectionState extends State<ConnectionSection> {
  late final TextEditingController _baseUrl;
  late final TextEditingController _token;

  @override
  void initState() {
    super.initState();
    final s = context.read<SettingsCubit>().state;
    _baseUrl = TextEditingController(text: s.baseUrl);
    _token = TextEditingController(text: s.token);
  }

  @override
  void dispose() {
    _baseUrl.dispose();
    _token.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return BlocListener<SettingsCubit, SettingsState>(
      listenWhen: (a, b) =>
          (!b.saving && b.token.isNotEmpty && _token.text.isEmpty) ||
          (b.baseUrl.isNotEmpty && _baseUrl.text.isEmpty),
      listener: (context, state) {
        if (state.baseUrl.isNotEmpty && _baseUrl.text.isEmpty) {
          _baseUrl.text = state.baseUrl;
        }
        if (state.token.isNotEmpty && _token.text.isEmpty) {
          _token.text = state.token;
        }
      },
      child: SettingsPanel(
        title: 'Connection',
        description:
            'Desktop talks to the UniChat control plane over HTTP. Token is stored securely when Keychain is available.',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SettingsFieldLabel('Base URL'),
                  TextField(
                    controller: _baseUrl,
                    decoration: const InputDecoration(
                      hintText: 'http://127.0.0.1:8787',
                    ),
                    onChanged: context.read<SettingsCubit>().setBaseUrl,
                  ),
                  const SizedBox(height: 16),
                  const SettingsFieldLabel('API token'),
                  TextField(
                    controller: _token,
                    obscureText: true,
                    decoration: const InputDecoration(
                      hintText: 'Optional if auth disabled',
                    ),
                    onChanged: context.read<SettingsCubit>().setToken,
                  ),
                  const SizedBox(height: 16),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: FilledButton.tonalIcon(
                      onPressed: () async {
                        final cubit = context.read<SettingsCubit>();
                        cubit.setBaseUrl(_baseUrl.text.trim());
                        cubit.setToken(_token.text.trim());
                        await context.read<ConnectionCubit>().connect(
                              baseUrl: _baseUrl.text.trim(),
                              token: _token.text.trim(),
                            );
                      },
                      icon: const Icon(Icons.wifi_tethering, size: 18),
                      label: const Text('Test connection'),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            BlocBuilder<ConnectionCubit, ServerConnectionState>(
              builder: (context, conn) {
                final ok = conn.connected;
                return SettingsCard(
                  child: Row(
                    children: [
                      Icon(
                        ok ? Icons.check_circle : Icons.error_outline,
                        color: ok ? Colors.green : Colors.orange,
                        size: 20,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          ok
                              ? (conn.statusMessage ?? 'Connected')
                              : (conn.error ?? 'Not connected'),
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                      if (conn.serverManaged)
                        const Chip(
                          label: Text('Managed'),
                          visualDensity: VisualDensity.compact,
                        ),
                    ],
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
