import 'dart:io';

import 'package:path/path.dart' as p;

/// Find the UniChat monorepo / server bundle root (directory with package.json name unichat).
Future<String?> locateUnichatRoot() async {
  final env = Platform.environment['UNICHAT_ROOT']?.trim();
  if (env != null && env.isNotEmpty && await isUnichatRoot(env)) {
    return p.normalize(env);
  }

  final exeDir = File(Platform.resolvedExecutable).parent.path;
  final bundleCandidates = <String>[
    // Dev: apps/unichat_desktop/server_bundle
    p.join(Directory.current.path, 'server_bundle'),
    p.join(Directory.current.path, 'unichat_server'),
    // Next to the binary
    p.join(exeDir, 'server_bundle'),
    p.join(exeDir, 'unichat_server'),
    // macOS .app: Contents/MacOS → Contents/Resources/unichat_server
    p.join(exeDir, '..', 'Resources', 'unichat_server'),
    p.join(exeDir, '..', 'Resources', 'server_bundle'),
    // Walk up from executable (release layouts)
    p.join(exeDir, '..', 'unichat_server'),
    p.join(exeDir, '..', '..', 'unichat_server'),
  ];

  for (final c in bundleCandidates) {
    final norm = p.normalize(c);
    if (await isUnichatRoot(norm)) return norm;
  }

  // Walk from process cwd (typical: apps/unichat_desktop during flutter run)
  var dir = Directory.current;
  for (var i = 0; i < 10; i++) {
    if (await isUnichatRoot(dir.path)) return dir.path;
    final parent = dir.parent;
    if (parent.path == dir.path) break;
    dir = parent;
  }

  // Explicit monorepo relative to package when run from apps/unichat_desktop
  final monorepo = p.normalize(p.join(Directory.current.path, '..', '..'));
  if (await isUnichatRoot(monorepo)) return monorepo;

  return null;
}

Future<bool> isUnichatRoot(String path) async {
  final pkg = File(p.join(path, 'package.json'));
  if (!await pkg.exists()) return false;
  try {
    final text = await pkg.readAsString();
    // package name "unichat" (root) — not unichat_desktop
    final nameMatch = RegExp(r'"name"\s*:\s*"unichat"').hasMatch(text);
    final hasServe =
        await File(p.join(path, 'dist', 'cli.js')).exists() ||
        await File(p.join(path, 'src', 'cli.ts')).exists();
    return nameMatch && hasServe;
  } catch (_) {
    return false;
  }
}
