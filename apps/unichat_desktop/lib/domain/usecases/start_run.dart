import '../entities/timeline_event.dart';
import '../repositories/run_repository.dart';

class StartRun {
  const StartRun(this._repo);

  final RunRepository _repo;

  /// Returns the NDJSON event stream for a new (or continued) run.
  Stream<TimelineEventEntity> call(StartRunParams params) =>
      _repo.startRun(params);
}
