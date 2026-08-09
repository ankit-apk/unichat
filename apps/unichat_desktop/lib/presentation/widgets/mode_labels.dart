import '../../domain/entities/conversation.dart';

/// UI labels for composer modes (docs/UX.md).
String conversationModeLabel(ConversationMode mode) {
  switch (mode.canonical) {
    case ConversationMode.auto:
      return 'Auto';
    case ConversationMode.ask:
      return 'Ask';
    case ConversationMode.plan:
      return 'Plan';
    case ConversationMode.tickets:
      return 'Tickets';
    case ConversationMode.execute:
      return 'Execute';
    case ConversationMode.workflow:
      return 'Team recipe';
    default:
      return 'Execute';
  }
}
