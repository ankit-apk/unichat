/// Simple line-based diff (no external null-unsafe packages).
/// Returns rows of (kind, text) where kind is 'eq' | 'add' | 'del'.
List<({String kind, String text})> lineDiff(String? before, String? after) {
  final a = (before ?? '').split('\n');
  final b = (after ?? '').split('\n');
  // LCS DP for moderate sizes; cap to keep UI snappy.
  if (a.length * b.length > 400000) {
    return [
      ...a.map((t) => (kind: 'del', text: t)),
      ...b.map((t) => (kind: 'add', text: t)),
    ];
  }
  final n = a.length;
  final m = b.length;
  final dp = List.generate(n + 1, (_) => List<int>.filled(m + 1, 0));
  for (var i = n - 1; i >= 0; i--) {
    for (var j = m - 1; j >= 0; j--) {
      if (a[i] == b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] > dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }
  final out = <({String kind, String text})>[];
  var i = 0;
  var j = 0;
  while (i < n && j < m) {
    if (a[i] == b[j]) {
      out.add((kind: 'eq', text: a[i]));
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.add((kind: 'del', text: a[i]));
      i++;
    } else {
      out.add((kind: 'add', text: b[j]));
      j++;
    }
  }
  while (i < n) {
    out.add((kind: 'del', text: a[i++]));
  }
  while (j < m) {
    out.add((kind: 'add', text: b[j++]));
  }
  return out;
}
