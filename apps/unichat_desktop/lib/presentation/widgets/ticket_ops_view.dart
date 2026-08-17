import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../data/models/json_helpers.dart';
import '../../domain/entities/plan.dart';

/// Parsed representation of a ticket item from `ticket_ops` or `tickets` JSON.
class ParsedTicketItem {
  const ParsedTicketItem({
    required this.id,
    required this.title,
    this.description = '',
    this.status = TicketStatus.queued,
    this.op = 'upsert',
    this.dependsOn = const [],
    this.yields,
    this.activity,
    this.execution,
    this.rawJson,
  });

  final String id;
  final String title;
  final String description;
  final TicketStatus status;
  final String op;
  final List<String> dependsOn;
  final String? yields;
  final String? activity;
  final Map<String, dynamic>? execution;
  final Map<String, dynamic>? rawJson;

  ParsedTicketItem mergeFromPlan(PlanTicketEntity? stored) {
    if (stored == null) return this;
    return ParsedTicketItem(
      id: id.isNotEmpty ? id : stored.id,
      title: title.trim().isNotEmpty ? title : stored.title,
      description: description.trim().isNotEmpty
          ? description
          : stored.description,
      status: status,
      op: op,
      dependsOn: dependsOn.isNotEmpty ? dependsOn : stored.dependsOn,
      yields: (yields != null && yields!.trim().isNotEmpty)
          ? yields
          : stored.yields,
      activity: (activity != null && activity!.trim().isNotEmpty)
          ? activity
          : stored.activity,
      execution: execution ?? stored.execution,
      rawJson: rawJson,
    );
  }

  static List<ParsedTicketItem>? tryParse(String rawText) {
    final trimmed = rawText.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;

    try {
      final decoded = jsonDecode(trimmed);
      return parseDecoded(decoded);
    } catch (_) {
      return null;
    }
  }

  static List<ParsedTicketItem>? parseDecoded(dynamic decoded) {
    if (decoded == null) return null;
    final root = asMapOrNull(decoded);
    final list = <ParsedTicketItem>[];

    if (root != null) {
      final ops = root['ticket_ops'];
      if (ops is List) {
        for (final raw in ops) {
          final item = _fromOp(asMapOrNull(raw), list.length);
          if (item != null) list.add(item);
        }
      } else {
        final tickets = root['tickets'];
        if (tickets is List) {
          for (final raw in tickets) {
            final item = _fromTicketMap(
              asMapOrNull(raw),
              list.length,
              'upsert',
            );
            if (item != null) list.add(item);
          }
        }
      }
    } else if (decoded is List) {
      for (final raw in decoded) {
        final map = asMapOrNull(raw);
        if (map == null) continue;
        if (map.containsKey('ticket') || map.containsKey('op')) {
          final item = _fromOp(map, list.length);
          if (item != null) list.add(item);
        } else if (map.containsKey('title') || map.containsKey('id')) {
          final item = _fromTicketMap(map, list.length, 'upsert');
          if (item != null) list.add(item);
        }
      }
    }

    return list.isEmpty ? null : list;
  }

  static ParsedTicketItem? _fromOp(Map<String, dynamic>? raw, int index) {
    if (raw == null) return null;
    final nested = Map<String, dynamic>.from(asMapOrNull(raw['ticket']) ?? raw);
    nested['id'] ??= raw['id'] ?? raw['ticket_id'];
    nested['title'] ??= raw['title'];
    nested['description'] ??= raw['description'];
    nested['status'] ??= raw['status'];
    return _fromTicketMap(
      nested,
      index,
      _normalizeOp(raw['op'] ?? raw['action']),
    );
  }

  static ParsedTicketItem? _fromTicketMap(
    Map<String, dynamic>? map,
    int index,
    String op,
  ) {
    if (map == null) return null;
    final id = (map['id'] ?? map['ticket_id'] ?? '').toString();
    final title =
        (map['title'] ??
                map['name'] ??
                (id.isNotEmpty ? 'Ticket $id' : 'Ticket'))
            .toString();
    return ParsedTicketItem(
      id: id.isEmpty ? 'T-${index + 1}' : id,
      title: title,
      description: _descriptionOf(map),
      status: TicketStatusX.parse(map['status']?.toString()),
      op: op,
      dependsOn: asStringList(map['depends_on'] ?? map['dependsOn']),
      yields: _nonEmpty(map['yields'] ?? map['delivers']),
      activity: _nonEmpty(map['activity']),
      execution: asMapOrNull(
        map['execution'] ?? map['execution_spec'] ?? map['executionSpec'],
      ),
      rawJson: map,
    );
  }

  static String _normalizeOp(Object? raw) {
    final op = (raw ?? 'upsert').toString().toLowerCase();
    if (op == 'create' || op == 'add' || op == 'update' || op == 'upsert') {
      return 'upsert';
    }
    return op;
  }

  static String _descriptionOf(Map<String, dynamic> map) {
    for (final key in [
      'description',
      'detail',
      'acceptance',
      'acceptance_criteria',
      'body',
    ]) {
      final value = map[key];
      if (value != null && value.toString().trim().isNotEmpty) {
        return value.toString();
      }
    }
    return '';
  }

  static String? _nonEmpty(Object? value) {
    if (value == null) return null;
    final text = value.toString().trim();
    return text.isEmpty ? null : text;
  }
}

/// Renders a container of interactive Ticket Cards for messages with ticket_ops.
class TicketOpsView extends StatelessWidget {
  const TicketOpsView({
    super.key,
    required this.tickets,
    this.rawJson,
    this.boardTickets = const [],
  });

  final List<ParsedTicketItem> tickets;
  final String? rawJson;
  final List<PlanTicketEntity> boardTickets;

  PlanTicketEntity? _stored(String id) {
    for (final ticket in boardTickets) {
      if (ticket.id == id || ticket.id.toLowerCase() == id.toLowerCase()) {
        return ticket;
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final resolved = [
      for (final ticket in tickets) ticket.mergeFromPlan(_stored(ticket.id)),
    ];

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 8),
      decoration: BoxDecoration(
        color: uni.panel,
        borderRadius: BorderRadius.circular(UniPalette.radiusLg),
        border: Border.all(color: uni.borderStrong),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Header Bar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(
              color: uni.panelSoft,
              borderRadius: const BorderRadius.only(
                topLeft: Radius.circular(UniPalette.radiusLg),
                topRight: Radius.circular(UniPalette.radiusLg),
              ),
              border: Border(bottom: BorderSide(color: uni.border)),
            ),
            child: Row(
              children: [
                Icon(Icons.view_kanban_outlined, size: 16, color: uni.accent),
                const SizedBox(width: 8),
                Text(
                  'Proposed Tickets',
                  style: GoogleFonts.outfit(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: uni.text,
                  ),
                ),
                const SizedBox(width: 6),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 1.5,
                  ),
                  decoration: BoxDecoration(
                    color: uni.accentSoft,
                    borderRadius: BorderRadius.circular(UniPalette.radiusPill),
                    border: Border.all(
                      color: uni.accent.withValues(alpha: 0.3),
                    ),
                  ),
                  child: Text(
                    '${tickets.length}',
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: uni.accent,
                    ),
                  ),
                ),
                const Spacer(),
                Text(
                  'Click to view details',
                  style: GoogleFonts.outfit(fontSize: 11, color: uni.muted),
                ),
              ],
            ),
          ),

          // Ticket Cards List
          Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              children: [
                for (var i = 0; i < tickets.length; i++) ...[
                  if (i > 0) const SizedBox(height: 8),
                  _TicketCardItem(
                    ticket: resolved[i],
                    onTap: () => showTicketDetailDialog(context, resolved[i]),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _TicketCardItem extends StatelessWidget {
  const _TicketCardItem({required this.ticket, required this.onTap});

  final ParsedTicketItem ticket;
  final VoidCallback onTap;

  Color _statusColor(TicketStatus status, UniPalette uni) {
    switch (status) {
      case TicketStatus.inProgress:
        return const Color(0xFF38BDF8); // Sky blue
      case TicketStatus.review:
        return const Color(0xFFA855F7); // Purple
      case TicketStatus.done:
        return uni.success;
      case TicketStatus.blocked:
        return uni.danger;
      case TicketStatus.queued:
        return uni.muted;
    }
  }

  String _statusLabel(TicketStatus status) {
    switch (status) {
      case TicketStatus.inProgress:
        return 'In progress';
      case TicketStatus.review:
        return 'Review';
      case TicketStatus.done:
        return 'Done';
      case TicketStatus.blocked:
        return 'Blocked';
      case TicketStatus.queued:
        return 'To do';
    }
  }

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    final statusCol = _statusColor(ticket.status, uni);

    return Material(
      color: uni.panelSoft,
      borderRadius: BorderRadius.circular(UniPalette.radius),
      child: InkWell(
        borderRadius: BorderRadius.circular(UniPalette.radius),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(UniPalette.radius),
            border: Border.all(color: uni.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Top Row: [ID Badge] [Op] [Status Badge] ➔ [Open icon]
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 2.5,
                    ),
                    decoration: BoxDecoration(
                      color: uni.bgElevated,
                      borderRadius: BorderRadius.circular(4),
                      border: Border.all(color: uni.borderStrong),
                    ),
                    child: Text(
                      ticket.id,
                      style: GoogleFonts.robotoMono(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: uni.accent,
                      ),
                    ),
                  ),
                  if (ticket.op != 'upsert') ...[
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: uni.panelActive,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        ticket.op,
                        style: GoogleFonts.outfit(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: uni.mutedStrong,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(width: 8),
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: statusCol,
                    ),
                  ),
                  const SizedBox(width: 4),
                  Text(
                    _statusLabel(ticket.status),
                    style: GoogleFonts.outfit(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: statusCol,
                    ),
                  ),
                  const Spacer(),
                  Icon(Icons.open_in_new_rounded, size: 14, color: uni.muted),
                ],
              ),
              const SizedBox(height: 8),

              // Title
              Text(
                ticket.title,
                style: GoogleFonts.outfit(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                  color: uni.text,
                  height: 1.35,
                ),
              ),

              // Description snippet
              if (ticket.description.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  ticket.description,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.outfit(
                    fontSize: 12,
                    color: uni.mutedStrong,
                    height: 1.4,
                  ),
                ),
              ],

              // Depends on / Yields tags
              if (ticket.dependsOn.isNotEmpty || ticket.yields != null) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    if (ticket.dependsOn.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: uni.bg,
                          borderRadius: BorderRadius.circular(4),
                          border: Border.all(color: uni.borderSoft),
                        ),
                        child: Text(
                          'depends on: ${ticket.dependsOn.join(', ')}',
                          style: GoogleFonts.outfit(
                            fontSize: 10.5,
                            color: uni.muted,
                          ),
                        ),
                      ),
                    if (ticket.yields != null && ticket.yields!.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: uni.bg,
                          borderRadius: BorderRadius.circular(4),
                          border: Border.all(color: uni.borderSoft),
                        ),
                        child: Text(
                          'yields: ${ticket.yields}',
                          style: GoogleFonts.outfit(
                            fontSize: 10.5,
                            color: uni.muted,
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Shows a floating popup dialog with complete ticket details.
void showTicketDetailDialog(BuildContext context, ParsedTicketItem ticket) {
  showDialog<void>(
    context: context,
    barrierDismissible: true,
    builder: (dialogContext) {
      final uni = dialogContext.uni;

      return Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 580),
          child: Container(
            decoration: BoxDecoration(
              color: uni.panel,
              borderRadius: BorderRadius.circular(UniPalette.radiusXl),
              border: Border.all(color: uni.borderStrong),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x66000000),
                  blurRadius: 28,
                  offset: Offset(0, 12),
                ),
              ],
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Modal Header
                Container(
                  padding: const EdgeInsets.fromLTRB(20, 16, 14, 14),
                  decoration: BoxDecoration(
                    color: uni.bgElevated,
                    borderRadius: const BorderRadius.only(
                      topLeft: Radius.circular(UniPalette.radiusXl),
                      topRight: Radius.circular(UniPalette.radiusXl),
                    ),
                    border: Border(bottom: BorderSide(color: uni.border)),
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: uni.accentSoft,
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(
                            color: uni.accent.withValues(alpha: 0.4),
                          ),
                        ),
                        child: Text(
                          ticket.id,
                          style: GoogleFonts.robotoMono(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: uni.accent,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text(
                        'Ticket Details',
                        style: GoogleFonts.outfit(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: uni.text,
                        ),
                      ),
                      const Spacer(),
                      IconButton(
                        tooltip: 'Close',
                        icon: const Icon(Icons.close_rounded, size: 18),
                        onPressed: () => Navigator.of(dialogContext).pop(),
                        visualDensity: VisualDensity.compact,
                      ),
                    ],
                  ),
                ),

                // Modal Body (Scrollable)
                Flexible(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // Title
                        Text(
                          ticket.title,
                          style: GoogleFonts.outfit(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            color: uni.text,
                            height: 1.3,
                          ),
                        ),
                        const SizedBox(height: 14),

                        // Status & Op chips
                        Row(
                          children: [
                            _DetailMetaChip(
                              label: 'Status',
                              value: ticket.status.apiValue.toUpperCase(),
                              accentColor: ticket.status == TicketStatus.done
                                  ? uni.success
                                  : ticket.status == TicketStatus.inProgress
                                  ? const Color(0xFF38BDF8)
                                  : uni.textSoft,
                            ),
                            if (ticket.op != 'upsert') ...[
                              const SizedBox(width: 8),
                              _DetailMetaChip(
                                label: 'Operation',
                                value: ticket.op.toUpperCase(),
                                accentColor: uni.accent,
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 16),
                        _TicketDetailSection(
                          title: 'Description',
                          body: ticket.description.trim().isEmpty
                              ? 'No description on this ticket yet.'
                              : ticket.description,
                          muted: ticket.description.trim().isEmpty,
                        ),
                        if (ticket.dependsOn.isNotEmpty)
                          _TicketDetailSection(
                            title: 'Dependencies',
                            body: ticket.dependsOn.join(', '),
                          ),
                        if (ticket.yields != null && ticket.yields!.isNotEmpty)
                          _TicketDetailSection(
                            title: 'Yields',
                            body: ticket.yields!,
                          ),
                        if (ticket.activity != null &&
                            ticket.activity!.isNotEmpty)
                          _TicketDetailSection(
                            title: 'Activity',
                            body: ticket.activity!,
                          ),
                        ..._executionDetailSections(ticket.execution),
                      ],
                    ),
                  ),
                ),

                // Modal Footer
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 20,
                    vertical: 12,
                  ),
                  decoration: BoxDecoration(
                    color: uni.bgElevated,
                    borderRadius: const BorderRadius.only(
                      bottomLeft: Radius.circular(UniPalette.radiusXl),
                      bottomRight: Radius.circular(UniPalette.radiusXl),
                    ),
                    border: Border(top: BorderSide(color: uni.border)),
                  ),
                  child: Row(
                    children: [
                      OutlinedButton.icon(
                        icon: const Icon(Icons.view_kanban_outlined, size: 15),
                        label: const Text('Open Board'),
                        onPressed: () {
                          Navigator.of(dialogContext).pop();
                          context.push('/tickets');
                        },
                      ),
                      const Spacer(),
                      FilledButton(
                        onPressed: () => Navigator.of(dialogContext).pop(),
                        child: const Text('Done'),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

class _TicketDetailSection extends StatelessWidget {
  const _TicketDetailSection({
    required this.title,
    required this.body,
    this.muted = false,
  });

  final String title;
  final String body;
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title.toUpperCase(),
            style: GoogleFonts.outfit(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.05,
              color: uni.muted,
            ),
          ),
          const SizedBox(height: 6),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: uni.panelSoft,
              borderRadius: BorderRadius.circular(UniPalette.radius),
              border: Border.all(color: uni.border),
            ),
            child: SelectableText(
              body,
              style: GoogleFonts.outfit(
                fontSize: 13.5,
                height: 1.5,
                color: muted ? uni.muted : uni.textSoft,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

List<Widget> _executionDetailSections(Map<String, dynamic>? execution) {
  if (execution == null || execution.isEmpty) return const [];
  final objective = (execution['objective'] ?? '').toString().trim();
  final contextLines = asStringList(execution['context']);
  final acceptance = asStringList(
    execution['acceptanceCriteria'] ?? execution['acceptance_criteria'],
  );
  final outOfScope = asStringList(
    execution['outOfScope'] ?? execution['out_of_scope'],
  );
  final files = asMapList(
    execution['fileChanges'] ?? execution['file_changes'] ?? execution['files'],
  );
  final tests = asMapList(execution['tests'] ?? execution['validation']);
  final fileLines = [
    for (final file in files)
      [
        '${(file['operation'] ?? 'edit').toString().toUpperCase()} ${file['path'] ?? ''}',
        if ((file['instructions'] is List) &&
            (file['instructions'] as List).isNotEmpty)
          ...(file['instructions'] as List).map((step) => '• $step'),
        if (file['instructions'] is String &&
            file['instructions'].toString().trim().isNotEmpty)
          '• ${file['instructions']}',
      ].where((line) => line.trim().isNotEmpty).join('\n'),
  ];
  final testLines = [
    for (final test in tests)
      [
        test['command']?.toString() ?? '',
        if ((test['expected'] ?? '').toString().trim().isNotEmpty)
          'Expected: ${test['expected']}',
      ].where((line) => line.trim().isNotEmpty).join('\n'),
  ];

  return [
    if (objective.isNotEmpty)
      _TicketDetailSection(title: 'Objective', body: objective),
    if (contextLines.isNotEmpty)
      _TicketDetailSection(title: 'Context', body: contextLines.join('\n')),
    if (fileLines.isNotEmpty)
      _TicketDetailSection(
        title: 'Exact file work',
        body: fileLines.join('\n\n'),
      ),
    if (acceptance.isNotEmpty)
      _TicketDetailSection(title: 'Acceptance', body: acceptance.join('\n')),
    if (testLines.isNotEmpty)
      _TicketDetailSection(title: 'Validation', body: testLines.join('\n\n')),
    if (outOfScope.isNotEmpty)
      _TicketDetailSection(title: 'Out of scope', body: outOfScope.join('\n')),
  ];
}

class _DetailMetaChip extends StatelessWidget {
  const _DetailMetaChip({
    required this.label,
    required this.value,
    required this.accentColor,
  });

  final String label;
  final String value;
  final Color accentColor;

  @override
  Widget build(BuildContext context) {
    final uni = context.uni;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: uni.panelSoft,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: uni.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            '$label: ',
            style: GoogleFonts.outfit(fontSize: 11.5, color: uni.muted),
          ),
          Text(
            value,
            style: GoogleFonts.outfit(
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: accentColor,
            ),
          ),
        ],
      ),
    );
  }
}
