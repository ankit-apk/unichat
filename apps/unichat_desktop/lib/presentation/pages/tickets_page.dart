import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/plan.dart';
import '../bloc/tickets/tickets_cubit.dart';

/// Simple tickets board: queued | in_progress | review | done | blocked.
class TicketsPage extends StatelessWidget {
  const TicketsPage({super.key});

  static const _columns = <(TicketStatus, String)>[
    (TicketStatus.queued, 'Queued'),
    (TicketStatus.inProgress, 'In progress'),
    (TicketStatus.review, 'Review'),
    (TicketStatus.done, 'Done'),
    (TicketStatus.blocked, 'Blocked'),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.uni.bg,
      appBar: AppBar(
        title: Text(
          'Tickets',
          style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
        ),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: () {
            if (context.canPop()) {
              context.pop();
            } else {
              context.go('/');
            }
          },
        ),
        actions: [
          BlocBuilder<TicketsCubit, TicketsUiState>(
            builder: (context, state) {
              final approved = state.plan?.isApproved ?? false;
              return Row(
                children: [
                  if (!approved && state.hasTickets)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: FilledButton(
                        onPressed: state.approving
                            ? null
                            : () => context.read<TicketsCubit>().approvePlan(),
                        child: Text(
                          state.approving ? 'Approving…' : 'Approve plan',
                        ),
                      ),
                    ),
                  if (approved)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: Chip(
                        label: Text(
                          'Approved',
                          style: GoogleFonts.outfit(
                            fontSize: 12,
                            color: context.uni.success,
                          ),
                        ),
                        backgroundColor:
                            context.uni.success.withValues(alpha: 0.12),
                        side: BorderSide(
                          color: context.uni.success.withValues(alpha: 0.35),
                        ),
                      ),
                    ),
                  Padding(
                    padding: const EdgeInsets.only(right: 12),
                    child: OutlinedButton(
                      onPressed: !state.hasTickets || state.executing
                          ? null
                          : () async {
                              await context.read<TicketsCubit>().executeNext();
                              if (context.mounted) {
                                context.go('/');
                              }
                            },
                      child: Text(
                        state.executing ? 'Starting…' : 'Execute next',
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        ],
      ),
      body: BlocBuilder<TicketsCubit, TicketsUiState>(
        builder: (context, state) {
          if (state.loading && !state.hasTickets) {
            return const Center(
              child: CircularProgressIndicator(strokeWidth: 2),
            );
          }
          if (!state.hasTickets) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(32),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'No tickets yet',
                      style: GoogleFonts.outfit(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: context.uni.text,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Run Plan mode to create a board, then Approve and Execute.',
                      textAlign: TextAlign.center,
                      style: GoogleFonts.outfit(
                        fontSize: 13,
                        color: context.uni.mutedStrong,
                      ),
                    ),
                    if (state.error != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        state.error!,
                        style: GoogleFonts.outfit(
                          fontSize: 12,
                          color: context.uni.danger,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            );
          }

          final plan = state.plan!;
          final approval = plan.approvalStatus.apiValue;

          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                child: Text(
                  '${plan.tickets.length} tickets · $approval'
                  '${plan.activeTicketId != null ? ' · active ${plan.activeTicketId}' : ''}',
                  style: GoogleFonts.outfit(
                    fontSize: 12,
                    color: context.uni.mutedStrong,
                  ),
                ),
              ),
              if (state.error != null)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Text(
                    state.error!,
                    style: GoogleFonts.outfit(
                      fontSize: 12,
                      color: context.uni.danger,
                    ),
                  ),
                ),
              Expanded(
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.fromLTRB(12, 4, 12, 16),
                  children: [
                    for (final (status, label) in _columns)
                      _TicketColumn(
                        label: label,
                        status: status,
                        tickets: state.ticketsFor(status),
                      ),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _TicketColumn extends StatelessWidget {
  const _TicketColumn({
    required this.label,
    required this.status,
    required this.tickets,
  });

  final String label;
  final TicketStatus status;
  final List<PlanTicketEntity> tickets;

  Color _accent(BuildContext context) {
    switch (status) {
      case TicketStatus.queued:
        return context.uni.mutedStrong;
      case TicketStatus.inProgress:
        return context.uni.accent;
      case TicketStatus.review:
        return context.uni.warning;
      case TicketStatus.done:
        return context.uni.success;
      case TicketStatus.blocked:
        return context.uni.danger;
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = _accent(context);
    return Container(
      width: 220,
      margin: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(
        color: context.uni.panelSoft,
        borderRadius: BorderRadius.circular(UniPalette.radiusLg),
        border: Border.all(color: context.uni.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
            child: Row(
              children: [
                Container(
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(
                    color: accent,
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    label.toUpperCase(),
                    style: GoogleFonts.outfit(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.06,
                      color: context.uni.muted,
                    ),
                  ),
                ),
                Text(
                  '${tickets.length}',
                  style: GoogleFonts.outfit(
                    fontSize: 11,
                    color: context.uni.mutedStrong,
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: tickets.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      '—',
                      style: GoogleFonts.outfit(
                        fontSize: 12,
                        color: context.uni.muted,
                      ),
                    ),
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(8, 0, 8, 10),
                    itemCount: tickets.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 6),
                    itemBuilder: (context, i) {
                      final t = tickets[i];
                      return _TicketCard(ticket: t, accent: accent);
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _TicketCard extends StatelessWidget {
  const _TicketCard({required this.ticket, required this.accent});

  final PlanTicketEntity ticket;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        color: context.uni.panel,
        borderRadius: BorderRadius.circular(UniPalette.radius),
        border: Border.all(color: context.uni.border),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              ticket.id.isEmpty ? ticket.title : ticket.id,
              style: GoogleFonts.outfit(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: accent,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              ticket.title.isEmpty ? '(untitled)' : ticket.title,
              style: GoogleFonts.outfit(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: context.uni.text,
              ),
            ),
            if (ticket.description.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                ticket.description,
                maxLines: 4,
                overflow: TextOverflow.ellipsis,
                style: GoogleFonts.outfit(
                  fontSize: 12,
                  color: context.uni.mutedStrong,
                ),
              ),
            ],
            if (ticket.owner != null || ticket.activity != null) ...[
              const SizedBox(height: 6),
              Text(
                [
                  if (ticket.owner != null) ticket.owner!,
                  if (ticket.activity != null) ticket.activity!,
                ].join(' · '),
                style: GoogleFonts.outfit(
                  fontSize: 11,
                  color: context.uni.muted,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
