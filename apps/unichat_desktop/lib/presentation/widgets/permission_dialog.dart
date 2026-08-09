import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/entities/permission.dart';

/// Modal barrier dialog for a pending ACP permission request.
///
/// Options render as buttons. Esc denies when a deny-like option exists.
/// Returns the chosen [optionId] via [Navigator.pop].
class PermissionDialog extends StatelessWidget {
  const PermissionDialog({
    super.key,
    required this.request,
    this.resolving = false,
  });

  final PermissionRequestEntity request;
  final bool resolving;

  /// Show modal; returns selected option id, or null if dismissed without choice.
  static Future<String?> show(
    BuildContext context, {
    required PermissionRequestEntity request,
    bool resolving = false,
  }) {
    return showDialog<String>(
      context: context,
      barrierDismissible: false,
      barrierColor: Colors.black54,
      builder: (ctx) => PermissionDialog(
        request: request,
        resolving: resolving,
      ),
    );
  }

  PermissionOptionEntity? get _denyOption {
    for (final o in request.options) {
      if (_isDenyLike(o)) return o;
    }
    return null;
  }

  bool _isDenyLike(PermissionOptionEntity o) {
    final key = '${o.optionId} ${o.name} ${o.kind ?? ''}'.toLowerCase();
    return key.contains('deny') ||
        key.contains('reject') ||
        key.contains('cancel') ||
        key.contains('refuse');
  }

  @override
  Widget build(BuildContext context) {
    final deny = _denyOption;
    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.escape): () {
          if (deny != null && !resolving) {
            Navigator.of(context).pop(deny.optionId);
          }
        },
      },
      child: Focus(
        autofocus: true,
        child: AlertDialog(
          backgroundColor: context.uni.panel,
          title: Row(
            children: [
              Icon(Icons.shield_outlined, color: context.uni.warning, size: 22),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  request.title,
                  style: GoogleFonts.outfit(
                    fontWeight: FontWeight.w700,
                    fontSize: 18,
                    color: context.uni.text,
                  ),
                ),
              ),
            ],
          ),
          content: SizedBox(
            width: 440,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (request.detail.isNotEmpty)
                  Text(
                    request.detail,
                    style: GoogleFonts.outfit(
                      fontSize: 13,
                      height: 1.45,
                      color: context.uni.textSoft,
                    ),
                  )
                else
                  Text(
                    'An agent is requesting permission to continue.',
                    style: GoogleFonts.outfit(
                      fontSize: 13,
                      color: context.uni.mutedStrong,
                    ),
                  ),
                const SizedBox(height: 8),
                Text(
                  'Deny keeps the session safer; Allow only if you trust this action.',
                  style: GoogleFonts.outfit(
                    fontSize: 12,
                    color: context.uni.muted,
                  ),
                ),
                if (resolving) ...[
                  const SizedBox(height: 16),
                  const LinearProgressIndicator(minHeight: 2),
                ],
              ],
            ),
          ),
          actions: [
            for (final opt in request.options)
              if (_isDenyLike(opt))
                TextButton(
                  onPressed: resolving
                      ? null
                      : () => Navigator.of(context).pop(opt.optionId),
                  child: Text(
                    opt.name,
                    style: GoogleFonts.outfit(color: context.uni.danger),
                  ),
                )
              else
                FilledButton(
                  onPressed: resolving
                      ? null
                      : () => Navigator.of(context).pop(opt.optionId),
                  child: Text(opt.name),
                ),
          ],
        ),
      ),
    );
  }
}
