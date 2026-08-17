import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;

import '../constants/api_constants.dart';
import 'repo_locator.dart';

/// Embeds the UniChat Node control plane as a child process so the desktop
/// app ships as one product (start app → server + UI).
///
/// Resolution order for server root:
/// 1. `UNICHAT_ROOT` env
/// 2. `server_bundle` / `unichat_server` next to the binary or cwd
/// 3. Walk cwd for monorepo `package.json` name `unichat`
///
/// Launch: prefer `node dist/cli.js serve`, else `npx tsx src/cli.ts serve`.
class UnichatServerProcess {
  UnichatServerProcess({
    this.preferredPort = 8787,
    this.startupTimeout = const Duration(seconds: 60),
  });

  final int preferredPort;
  final Duration startupTimeout;

  Process? _process;
  int _port = 8787;
  bool _managed = false;
  String? _root;
  final _log = StringBuffer();

  String get baseUrl => 'http://127.0.0.1:$_port';
  int get port => _port;
  bool get isManaged => _managed;
  String? get serverRoot => _root;
  String get recentLog => _log.toString();

  /// Ensure a healthy API is reachable. Reuses an existing healthy server when
  /// present; otherwise spawns one and waits for `/api/health`.
  Future<void> ensureRunning() async {
    _port = preferredPort;
    final fromAppBundle = Platform.resolvedExecutable.contains(
      '.app/Contents/MacOS',
    );

    if (!fromAppBundle && await _isHealthy(baseUrl)) {
      _managed = false;
      return;
    }

    final root = await locateUnichatRoot();
    if (root == null) {
      throw StateError(
        'Could not find the UniChat server.\n'
        '• Dev: run from the monorepo (apps/unichat_desktop) or set UNICHAT_ROOT\n'
        '• Ship: place a server_bundle (see scripts/bundle-server-for-desktop.sh) '
        'next to the app or under Contents/Resources/unichat_server',
      );
    }
    _root = root;

    Object? lastError;
    for (var i = 0; i < 6; i++) {
      final port = preferredPort + i;
      final url = 'http://127.0.0.1:$port';

      if (await _isHealthy(url)) {
        if (fromAppBundle) continue;
        _port = port;
        _managed = false;
        return;
      }

      try {
        await stop();
        await _spawn(root, port);
        await _waitHealthy(url);
        _port = port;
        _managed = true;
        return;
      } catch (e) {
        lastError = e;
        await stop();
      }
    }

    throw StateError(
      'Failed to start UniChat server on ports '
      '$preferredPort–${preferredPort + 5}.\n'
      'Last error: $lastError\n'
      'Log:\n${_tailLog()}',
    );
  }

  Future<void> stop() async {
    final proc = _process;
    _process = null;
    if (proc == null) return;

    try {
      if (Platform.isWindows) {
        // Kill process tree on Windows
        await Process.run('taskkill', ['/PID', '${proc.pid}', '/T', '/F']);
      } else {
        proc.kill(ProcessSignal.sigterm);
        try {
          await proc.exitCode.timeout(const Duration(seconds: 4));
        } on TimeoutException {
          proc.kill(ProcessSignal.sigkill);
        }
      }
    } catch (_) {
      try {
        proc.kill(ProcessSignal.sigkill);
      } catch (_) {}
    }
    _managed = false;
  }

  Future<void> _spawn(String root, int port) async {
    final distCli = File(p.join(root, 'dist', 'cli.js'));
    final useDist = await distCli.exists();

    final node = await _resolveExecutable(
      Platform.isWindows ? 'node.exe' : 'node',
    );
    if (node == null) {
      throw StateError(
        'Node.js not found on PATH. Install Node ≥ 20 to run the UniChat server.',
      );
    }

    late final String executable;
    late final List<String> args;

    if (useDist) {
      executable = node;
      args = [distCli.path, 'serve', '--port', '$port'];
    } else {
      final npx = await _resolveExecutable(
        Platform.isWindows ? 'npx.cmd' : 'npx',
      );
      if (npx == null) {
        throw StateError(
          'No dist/cli.js and npx not found. Run `npm run build` in the UniChat repo.',
        );
      }
      executable = npx;
      args = [
        '--yes',
        'tsx',
        'src/cli.ts',
        'serve',
        '--port',
        '$port',
      ];
    }

    _appendLog('Starting: $executable ${args.join(' ')} (cwd=$root)\n');

    final env = <String, String>{
      ...Platform.environment,
      'PATH': _desktopPath(),
      if (Platform.environment['UNICHAT_ALLOW_INSECURE'] == null)
        'UNICHAT_ALLOW_INSECURE': '0',
    };

    _process = await Process.start(
      executable,
      args,
      workingDirectory: root,
      environment: env,
      includeParentEnvironment: true,
      mode: ProcessStartMode.normal,
      runInShell: Platform.isWindows,
    );

    _process!.stdout
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .listen((line) => _appendLog('[out] $line\n'));
    _process!.stderr
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .listen((line) => _appendLog('[err] $line\n'));

    // Fail fast if process exits immediately
    unawaited(
      _process!.exitCode.then((code) {
        _appendLog('Server process exited with code $code\n');
        if (_managed && _process != null) {
          _process = null;
        }
      }),
    );

    // Brief settle so bind errors show up in log
    await Future<void>.delayed(const Duration(milliseconds: 400));
    if (_process == null) {
      throw StateError('Server process exited immediately.\n${_tailLog()}');
    }
  }

  Future<void> _waitHealthy(String url) async {
    final deadline = DateTime.now().add(startupTimeout);
    while (DateTime.now().isBefore(deadline)) {
      if (_process != null) {
        // Check if process already died
        try {
          // non-blocking: exitCode is Future — use timeout 0 pattern via race
        } catch (_) {}
      }
      if (await _isHealthy(url)) return;
      // If process is gone, abort
      final proc = _process;
      if (proc != null) {
        final dead = await Future.any<bool>([
          proc.exitCode.then((_) => true),
          Future<bool>.delayed(const Duration(milliseconds: 50), () => false),
        ]);
        if (dead) {
          throw StateError(
            'Server process died before becoming healthy.\n${_tailLog()}',
          );
        }
      }
      await Future<void>.delayed(const Duration(milliseconds: 350));
    }
    throw StateError(
      'Timed out waiting for $url/api/health after ${startupTimeout.inSeconds}s.\n'
      '${_tailLog()}',
    );
  }

  Future<bool> _isHealthy(String baseUrl) async {
    final dio = Dio(
      BaseOptions(
        baseUrl: baseUrl,
        connectTimeout: const Duration(seconds: 2),
        receiveTimeout: const Duration(seconds: 2),
        validateStatus: (c) => c != null && c >= 200 && c < 500,
      ),
    );
    try {
      final res = await dio.get(ApiConstants.healthPath);
      return res.statusCode == 200;
    } catch (_) {
      return false;
    } finally {
      dio.close(force: true);
    }
  }

  Future<String?> _resolveExecutable(String name) async {
    for (final dir in _desktopBinDirs()) {
      final candidate = p.join(dir, name);
      if (await File(candidate).exists()) return candidate;
    }
    try {
      final result = await Process.run(
        Platform.isWindows ? 'where' : 'which',
        [name],
        runInShell: Platform.isWindows,
        environment: {...Platform.environment, 'PATH': _desktopPath()},
      );
      if (result.exitCode != 0) return null;
      final out = (result.stdout as String).trim();
      if (out.isEmpty) return null;
      return out.split(RegExp(r'[\r\n]+')).first.trim();
    } catch (_) {
      return null;
    }
  }

  static List<String> _desktopBinDirs() {
    final home = Platform.environment['HOME'] ?? '';
    return [
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/opt/homebrew/opt/node/bin',
      if (home.isNotEmpty) p.join(home, '.grok', 'bin'),
      if (home.isNotEmpty) p.join(home, '.local', 'bin'),
      '/usr/bin',
    ];
  }

  static String _desktopPath() {
    final sep = Platform.isWindows ? ';' : ':';
    final extra = _desktopBinDirs().join(sep);
    final current = Platform.environment['PATH'] ?? '';
    return current.isEmpty ? extra : '$extra$sep$current';
  }

  void _appendLog(String chunk) {
    _log.write(chunk);
    if (_log.length > 12000) {
      final s = _log.toString();
      _log
        ..clear()
        ..write(s.substring(s.length - 8000));
    }
  }

  String _tailLog() {
    final s = _log.toString();
    if (s.length <= 2500) return s;
    return s.substring(s.length - 2500);
  }
}
