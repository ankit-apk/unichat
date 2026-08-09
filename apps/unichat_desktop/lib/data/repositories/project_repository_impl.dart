import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../../domain/repositories/project_repository.dart';

/// Persists recent project paths in SharedPreferences as a JSON string list.
class ProjectRepositoryImpl implements ProjectRepository {
  ProjectRepositoryImpl({SharedPreferences? prefs}) : _cachedPrefs = prefs;

  static const _key = 'unichat.recentProjects';
  static const _maxRecents = 10;

  SharedPreferences? _cachedPrefs;

  Future<SharedPreferences> _getPrefs() async {
    return _cachedPrefs ??= await SharedPreferences.getInstance();
  }

  @override
  Future<List<String>> getRecents() async {
    final prefs = await _getPrefs();
    final raw = prefs.getString(_key);
    if (raw == null || raw.isEmpty) return const [];
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! List) return const [];
      return decoded
          .map((e) => e.toString().trim())
          .where((s) => s.isNotEmpty)
          .toList(growable: false);
    } catch (_) {
      return const [];
    }
  }

  @override
  Future<void> addRecent(String path) async {
    final trimmed = path.trim();
    if (trimmed.isEmpty) return;

    final prefs = await _getPrefs();
    final current = List<String>.from(await getRecents());
    current.removeWhere((p) => p == trimmed);
    current.insert(0, trimmed);
    if (current.length > _maxRecents) {
      current.removeRange(_maxRecents, current.length);
    }
    await prefs.setString(_key, jsonEncode(current));
  }

  @override
  Future<void> clearRecents() async {
    final prefs = await _getPrefs();
    await prefs.remove(_key);
  }
}
