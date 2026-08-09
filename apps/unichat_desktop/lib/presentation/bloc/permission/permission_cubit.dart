import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/services/desktop_notifications.dart';
import '../../../domain/entities/permission.dart';
import '../../../domain/entities/timeline_event.dart';
import '../../../domain/repositories/permission_repository.dart';

class PermissionUiState extends Equatable {
  const PermissionUiState({
    this.current,
    this.resolving = false,
    this.error,
    this.polling = false,
  });

  final PermissionRequestEntity? current;
  final bool resolving;
  final String? error;
  final bool polling;

  PermissionUiState copyWith({
    PermissionRequestEntity? current,
    bool? resolving,
    String? error,
    bool? polling,
    bool clearCurrent = false,
    bool clearError = false,
  }) {
    return PermissionUiState(
      current: clearCurrent ? null : (current ?? this.current),
      resolving: resolving ?? this.resolving,
      error: clearError ? null : (error ?? this.error),
      polling: polling ?? this.polling,
    );
  }

  @override
  List<Object?> get props => [current, resolving, error, polling];
}

/// Tracks pending ACP permission requests via stream + 2s poll while a run is active.
class PermissionCubit extends Cubit<PermissionUiState> {
  PermissionCubit(
    this._repo, {
    DesktopNotifications? notifications,
  })  : _notifications = notifications ?? DesktopNotifications.noop,
        super(const PermissionUiState());

  final PermissionRepository _repo;
  final DesktopNotifications _notifications;

  Timer? _pollTimer;
  String? _conversationId;
  String? _lastNotifiedId;

  /// Start / restart polling every 2s for [conversationId] (null = all).
  void startPolling({String? conversationId}) {
    _conversationId = conversationId;
    _pollTimer?.cancel();
    emit(state.copyWith(polling: true, clearError: true));
    // Immediate tick, then every 2s.
    unawaited(_tick());
    _pollTimer = Timer.periodic(const Duration(seconds: 2), (_) {
      unawaited(_tick());
    });
  }

  void stopPolling() {
    _pollTimer?.cancel();
    _pollTimer = null;
    if (state.polling) {
      emit(state.copyWith(polling: false));
    }
  }

  /// Ingest a timeline / NDJSON event with kind or type `permission`.
  void ingestEvent(TimelineEventEntity event) {
    final kind = event.kind.toLowerCase();
    if (kind != 'permission' && kind != 'awaiting_permission') return;

    final payload = event.payload ?? const <String, dynamic>{};
    final requestRaw = payload['request'];
    Map<String, dynamic>? map;
    if (requestRaw is Map) {
      map = Map<String, dynamic>.from(requestRaw);
    } else if (payload.containsKey('options') ||
        payload.containsKey('title') ||
        payload.containsKey('id')) {
      map = Map<String, dynamic>.from(payload);
    }
    if (map == null) return;

    map.putIfAbsent(
      'conversationId',
      () => event.conversationId.isNotEmpty ? event.conversationId : null,
    );
    map.putIfAbsent('runId', () => event.runId);

    final req = PermissionRequestEntity.fromJson(map);
    _setCurrent(req);
  }

  /// Directly set current request (e.g. from NDJSON `type==permission`).
  void setFromRequest(Map<String, dynamic> requestJson) {
    _setCurrent(PermissionRequestEntity.fromJson(requestJson));
  }

  void clear() {
    _lastNotifiedId = null;
    emit(state.copyWith(clearCurrent: true, clearError: true, resolving: false));
  }

  Future<void> resolve(String optionId) async {
    final current = state.current;
    if (current == null || state.resolving) return;
    emit(state.copyWith(resolving: true, clearError: true));
    final result = await _repo.resolve(current.id, optionId);
    result.fold(
      (f) => emit(state.copyWith(resolving: false, error: f.message)),
      (_) {
        _lastNotifiedId = null;
        emit(
          state.copyWith(
            resolving: false,
            clearCurrent: true,
            clearError: true,
          ),
        );
        // Refresh in case another request is queued.
        unawaited(_tick());
      },
    );
  }

  /// Resolve with the first option whose id/name looks like deny/reject/cancel.
  Future<void> denyIfPossible() async {
    final current = state.current;
    if (current == null) return;
    final deny = _findDenyOption(current);
    if (deny != null) {
      await resolve(deny.optionId);
    }
  }

  Future<void> _tick() async {
    final result = await _repo.listPending(conversationId: _conversationId);
    if (isClosed) return;
    result.fold(
      (_) {
        // Poll failures are quiet — stream path still works.
      },
      (list) {
        if (list.isEmpty) {
          if (state.current != null) {
            emit(state.copyWith(clearCurrent: true, clearError: true));
          }
          return;
        }
        // Prefer matching conversation if set; otherwise first pending.
        PermissionRequestEntity next = list.first;
        final cid = _conversationId;
        if (cid != null && cid.isNotEmpty) {
          for (final r in list) {
            if (r.conversationId == cid) {
              next = r;
              break;
            }
          }
        }
        _setCurrent(next);
      },
    );
  }

  void _setCurrent(PermissionRequestEntity req) {
    final changed = state.current?.id != req.id;
    if (!changed && state.current == req) return;
    emit(state.copyWith(current: req, clearError: true));
    if (changed && _lastNotifiedId != req.id) {
      _lastNotifiedId = req.id;
      unawaited(
        _notifications.notifyPermissionRequest(
          title: req.title,
          body: req.detail.isNotEmpty ? req.detail : 'Agent needs your approval',
        ),
      );
    }
  }

  static PermissionOptionEntity? _findDenyOption(PermissionRequestEntity req) {
    for (final o in req.options) {
      final key = '${o.optionId} ${o.name} ${o.kind ?? ''}'.toLowerCase();
      if (key.contains('deny') ||
          key.contains('reject') ||
          key.contains('cancel') ||
          key.contains('refuse')) {
        return o;
      }
    }
    return null;
  }

  @override
  Future<void> close() {
    _pollTimer?.cancel();
    return super.close();
  }
}
