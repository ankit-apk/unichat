import 'package:flutter_test/flutter_test.dart';
import 'package:unichat_desktop/domain/services/line_diff.dart';

void main() {
  test('lineDiff marks added and removed lines', () {
    final rows = lineDiff('a\nb\nc', 'a\nx\nc');
    expect(rows.where((r) => r.kind == 'del').map((r) => r.text), ['b']);
    expect(rows.where((r) => r.kind == 'add').map((r) => r.text), ['x']);
    expect(rows.where((r) => r.kind == 'eq').map((r) => r.text), ['a', 'c']);
  });
}
