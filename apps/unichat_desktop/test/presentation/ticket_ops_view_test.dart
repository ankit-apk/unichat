import 'package:flutter_test/flutter_test.dart';
import 'package:unichat_desktop/domain/entities/plan.dart';
import 'package:unichat_desktop/presentation/widgets/ticket_ops_view.dart';

void main() {
  group('ParsedTicketItem', () {
    test('parses op create with nested ticket body', () {
      const json = '''
      {
        "ticket_ops": [
          {
            "op": "create",
            "ticket": {
              "id": "T-1",
              "title": "Draft Beckn media/OTT domain taxonomy (v0)",
              "description": "Define domain terms for media/OTT",
              "status": "queued",
              "depends_on": ["T-0"],
              "yields": "taxonomy.md",
              "execution": {
                "objective": "Publish a v0 taxonomy",
                "file_changes": [{"path": "docs/taxonomy.md", "operation": "create"}]
              }
            }
          }
        ]
      }
      ''';

      final items = ParsedTicketItem.tryParse(json);
      expect(items, isNotNull);
      expect(items!.single.id, 'T-1');
      expect(items.single.op, 'upsert');
      expect(items.single.description, 'Define domain terms for media/OTT');
      expect(items.single.dependsOn, ['T-0']);
      expect(items.single.yields, 'taxonomy.md');
      expect(items.single.execution, isNotNull);
      expect(items.single.execution!['objective'], 'Publish a v0 taxonomy');
    });

    test('reads description aliases and merges board ticket', () {
      const json = '''
      {
        "ticket_ops": [
          {
            "op": "create",
            "ticket": {
              "id": "T-1",
              "title": "Thin title",
              "detail": "Acceptance: list OTT catalog entities"
            }
          }
        ]
      }
      ''';
      final parsed = ParsedTicketItem.tryParse(json)!.single;
      expect(parsed.description, 'Acceptance: list OTT catalog entities');

      const board = PlanTicketEntity(
        id: 'T-1',
        title: 'Board title',
        description: 'Full board description with acceptance criteria.',
        status: TicketStatus.queued,
        dependsOn: ['T-0'],
        yields: 'from-board.md',
        activity: 'minted',
        execution: {'objective': 'From store'},
      );
      final thin = ParsedTicketItem(id: 'T-1', title: 'Thin title');
      final merged = thin.mergeFromPlan(board);
      expect(merged.description, 'Full board description with acceptance criteria.');
      expect(merged.dependsOn, ['T-0']);
      expect(merged.yields, 'from-board.md');
      expect(merged.activity, 'minted');
      expect(merged.execution!['objective'], 'From store');
    });

    test('parses ticket_ops upsert correctly', () {
      const json = '''
      {
        "ticket_ops": [
          {
            "op": "upsert",
            "ticket": {
              "id": "T-1",
              "title": "Validate webhook signatures",
              "description": "Ensure HMAC SHA256 timing safety",
              "status": "in_progress",
              "depends_on": ["T-0"],
              "yields": "validator.ts"
            }
          }
        ]
      }
      ''';

      final items = ParsedTicketItem.tryParse(json);
      expect(items, isNotNull);
      expect(items!.length, 1);
      expect(items.first.id, 'T-1');
      expect(items.first.title, 'Validate webhook signatures');
      expect(items.first.description, 'Ensure HMAC SHA256 timing safety');
      expect(items.first.status, TicketStatus.inProgress);
      expect(items.first.op, 'upsert');
      expect(items.first.dependsOn, ['T-0']);
      expect(items.first.yields, 'validator.ts');
    });

    test('parses tickets array correctly', () {
      const json = '''
      {
        "tickets": [
          {
            "id": "T-10",
            "title": "Add rate limiter",
            "status": "queued"
          },
          {
            "id": "T-11",
            "title": "Add retry mechanism",
            "status": "review"
          }
        ]
      }
      ''';

      final items = ParsedTicketItem.tryParse(json);
      expect(items, isNotNull);
      expect(items!.length, 2);
      expect(items[0].id, 'T-10');
      expect(items[0].status, TicketStatus.queued);
      expect(items[1].id, 'T-11');
      expect(items[1].status, TicketStatus.review);
    });

    test('returns null for non-ticket json', () {
      const json = '{"result": true, "message": "hello"}';
      final items = ParsedTicketItem.tryParse(json);
      expect(items, isNull);
    });
  });
}
