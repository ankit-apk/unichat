/// Local recent project folders (absolute paths).
abstract class ProjectRepository {
  /// Most-recently-used absolute paths (newest first).
  Future<List<String>> getRecents();

  /// Insert [path] at front; cap list length; de-dupe.
  Future<void> addRecent(String path);

  Future<void> clearRecents();
}
