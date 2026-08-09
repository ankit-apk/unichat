import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../domain/entities/conversation.dart';
import '../../../domain/usecases/create_conversation.dart';
import '../../../domain/usecases/list_conversations.dart';

class ConversationsState extends Equatable {
  const ConversationsState({
    this.items = const [],
    this.selectedId,
    this.loading = false,
    this.error,
  });

  final List<ConversationEntity> items;
  final String? selectedId;
  final bool loading;
  final String? error;

  ConversationEntity? get selected {
    if (selectedId == null) return null;
    for (final c in items) {
      if (c.id == selectedId) return c;
    }
    return null;
  }

  ConversationsState copyWith({
    List<ConversationEntity>? items,
    String? selectedId,
    bool? loading,
    String? error,
    bool clearSelected = false,
    bool clearError = false,
  }) {
    return ConversationsState(
      items: items ?? this.items,
      selectedId: clearSelected ? null : (selectedId ?? this.selectedId),
      loading: loading ?? this.loading,
      error: clearError ? null : (error ?? this.error),
    );
  }

  @override
  List<Object?> get props => [items, selectedId, loading, error];
}

class ConversationsCubit extends Cubit<ConversationsState> {
  ConversationsCubit(this._list, this._create)
      : super(const ConversationsState());

  final ListConversations _list;
  final CreateConversation _create;

  Future<void> load() async {
    emit(state.copyWith(loading: true, clearError: true));
    final result = await _list();
    result.fold(
      (f) => emit(state.copyWith(loading: false, error: f.message)),
      (items) {
        final keep = items.any((c) => c.id == state.selectedId)
            ? state.selectedId
            : (items.isNotEmpty ? items.first.id : null);
        emit(
          state.copyWith(
            items: items,
            selectedId: keep,
            loading: false,
            clearError: true,
            clearSelected: keep == null,
          ),
        );
      },
    );
  }

  void select(String? id) {
    emit(state.copyWith(selectedId: id, clearSelected: id == null));
  }

  Future<ConversationEntity?> create({
    required String folder,
    String? title,
  }) async {
    emit(state.copyWith(loading: true, clearError: true));
    final result = await _create(
      CreateConversationParams(folder: folder, title: title),
    );
    return result.fold(
      (f) {
        emit(state.copyWith(loading: false, error: f.message));
        return null;
      },
      (conv) {
        final next = [conv, ...state.items];
        emit(
          state.copyWith(
            items: next,
            selectedId: conv.id,
            loading: false,
            clearError: true,
          ),
        );
        return conv;
      },
    );
  }
}
