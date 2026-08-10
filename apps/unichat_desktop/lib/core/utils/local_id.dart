import 'dart:math';

/// Short unique id for local create (personas, steps, recipes).
/// Mirrors web `newLocalId(prefix)`.
String newLocalId(String prefix) {
  final r = Random.secure();
  final n = r.nextInt(0x7fffffff).toRadixString(36);
  final t = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
  return '${prefix}_$t$n';
}
