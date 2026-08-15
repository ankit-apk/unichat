/// UniChat desktop domain layer (pure Dart).
///
/// Entities, repository ports, and use cases. No Flutter / Dio imports.
library;

// Core re-exports used by domain consumers
export '../core/error/failures.dart';
export '../core/utils/result.dart';

// Entities
export 'entities/agent_profile.dart';
export 'entities/cast_row.dart';
export 'entities/conversation.dart';
export 'entities/persona.dart';
export 'entities/recipe_template.dart';
export 'entities/plan.dart';
export 'entities/run.dart';
export 'entities/settings.dart';
export 'entities/timeline_event.dart';
export 'entities/diff.dart';
export 'entities/permission.dart';
export 'services/line_diff.dart';
export 'entities/workflow.dart';

// Repositories (abstract ports)
export 'repositories/auth_repository.dart';
export 'repositories/conversation_repository.dart';
export 'repositories/git_repository.dart';
export 'repositories/permission_repository.dart';
export 'repositories/project_repository.dart';
export 'repositories/run_repository.dart';
export 'repositories/settings_repository.dart';

// Use cases
export 'usecases/apply_run.dart';
export 'usecases/cancel_run.dart';
export 'usecases/connect_server.dart';
export 'usecases/create_conversation.dart';
export 'usecases/get_run_diff.dart';
export 'usecases/get_settings.dart';
export 'usecases/get_timeline.dart';
export 'usecases/list_conversations.dart';
export 'usecases/list_runs.dart';
export 'usecases/pick_project_folder.dart';
export 'usecases/recipe_cast_line.dart';
export 'usecases/create_tickets_from_plan.dart';
export 'usecases/review_run_response.dart';
export 'usecases/save_settings.dart';
export 'usecases/start_run.dart';
