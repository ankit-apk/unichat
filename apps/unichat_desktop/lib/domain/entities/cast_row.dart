import 'package:equatable/equatable.dart';

import 'timeline_event.dart';

/// Visual state of one cast row on the run summary card.
enum CastRowState {
  done,
  active,
  pending,
}

/// Compact cast timeline row for the run summary card.
class CastTimelineRow extends Equatable {
  const CastTimelineRow({
    required this.state,
    required this.label,
  });

  final CastRowState state;
  final String label;

  CastTimelineRow copyWith({
    CastRowState? state,
    String? label,
  }) {
    return CastTimelineRow(
      state: state ?? this.state,
      label: label ?? this.label,
    );
  }

  @override
  List<Object?> get props => [state, label];
}

/// Build cast timeline rows from workflow_step events (mirrors TS castTimelineFromEvents).
List<CastTimelineRow> castTimelineFromEvents(
  List<TimelineEventEntity> events, {
  int? totalSteps,
  int? currentStep,
  bool running = false,
}) {
  final steps = <({int index, String label})>[];
  for (final e in events) {
    if (e.kind != 'workflow_step') continue;
    final p = e.payload ?? const <String, dynamic>{};
    final persona = p['persona'];
    final step = p['step'];
    final name = persona is Map
        ? (persona['name'] as String?) ?? 'Agent'
        : 'Agent';
    final job = step is Map
        ? (step['label'] as String?) ??
            (step['job'] as String?) ??
            'step'
        : 'step';
    final index = p['stepIndex'] is int
        ? p['stepIndex'] as int
        : (p['stepIndex'] is num ? (p['stepIndex'] as num).toInt() : 0);
    steps.add((index: index, label: '$name · $job'));
  }

  final byIndex = <int, String>{};
  for (final s in steps) {
    byIndex[s.index] = s.label;
  }
  final ordered = byIndex.entries.toList()
    ..sort((a, b) => a.key.compareTo(b.key));

  final total = totalSteps ?? ordered.length;
  final current = currentStep ??
      (running ? (ordered.isEmpty ? 0 : ordered.length - 1) : ordered.length);

  final rows = <CastTimelineRow>[];
  final maxLen = total > ordered.length ? total : ordered.length;
  for (var i = 0; i < maxLen; i++) {
    String? label;
    for (final e in ordered) {
      if (e.key == i) {
        label = e.value;
        break;
      }
    }
    label ??= 'Step ${i + 1}';

    CastRowState state = CastRowState.pending;
    if (i < current) {
      state = CastRowState.done;
    } else if (i == current && running) {
      state = CastRowState.active;
    } else if (i < ordered.length && !running) {
      state = CastRowState.done;
    } else if (i == ordered.length - 1 && !running && ordered.isNotEmpty) {
      state = CastRowState.done;
    }
    rows.add(CastTimelineRow(state: state, label: label));
  }

  final hasVerify = events.any(
    (e) =>
        e.kind == 'gates' ||
        (e.summary.toLowerCase().contains('verif')),
  );
  final hasAwait = events.any((e) => e.kind == 'awaiting_approval');
  if (hasVerify || hasAwait) {
    final verifyDone = events.any(
      (e) =>
          e.kind == 'awaiting_approval' ||
          e.kind == 'completed' ||
          e.kind == 'apply_done',
    );
    rows.add(
      CastTimelineRow(
        state: verifyDone
            ? CastRowState.done
            : running
                ? CastRowState.active
                : CastRowState.pending,
        label: 'Final verification',
      ),
    );
  }
  return rows;
}
