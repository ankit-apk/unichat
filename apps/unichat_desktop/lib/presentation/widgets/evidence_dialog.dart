import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';
import '../../domain/repositories/run_repository.dart';
import '../../injection.dart';

/// Pretty-print run evidence / report JSON in a selectable scroll view.
Future<void> showEvidenceDialog(
  BuildContext context, {
  required String runId,
}) async {
  await showDialog<void>(
    context: context,
    builder: (ctx) => EvidenceDialog(runId: runId),
  );
}

class EvidenceDialog extends StatefulWidget {
  const EvidenceDialog({super.key, required this.runId});

  final String runId;

  @override
  State<EvidenceDialog> createState() => _EvidenceDialogState();
}

class _EvidenceDialogState extends State<EvidenceDialog> {
  bool _loading = true;
  String? _error;
  String _pretty = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final result = await getIt<RunRepository>().getReport(widget.runId);
    if (!mounted) return;
    result.fold(
      (f) => setState(() {
        _loading = false;
        _error = f.message;
      }),
      (json) {
        try {
          const encoder = JsonEncoder.withIndent('  ');
          setState(() {
            _loading = false;
            _pretty = encoder.convert(json);
          });
        } catch (e) {
          setState(() {
            _loading = false;
            _pretty = json.toString();
          });
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: context.uni.panel,
      title: Row(
        children: [
          Expanded(
            child: Text(
              'Evidence · ${widget.runId}',
              style: GoogleFonts.outfit(
                fontWeight: FontWeight.w700,
                fontSize: 16,
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          if (!_loading && _error == null && _pretty.isNotEmpty)
            IconButton(
              tooltip: 'Copy',
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: _pretty));
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Copied report JSON')),
                  );
                }
              },
              icon: const Icon(Icons.copy_outlined, size: 18),
            ),
        ],
      ),
      content: SizedBox(
        width: 640,
        height: 480,
        child: _loading
            ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
            : _error != null
                ? Center(
                    child: Text(
                      _error!,
                      style: GoogleFonts.outfit(color: context.uni.danger),
                    ),
                  )
                : Scrollbar(
                    child: SingleChildScrollView(
                      child: SelectableText(
                        _pretty,
                        style: GoogleFonts.robotoMono(
                          fontSize: 12,
                          height: 1.45,
                          color: context.uni.textSoft,
                        ),
                      ),
                    ),
                  ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
        if (_error != null)
          TextButton(
            onPressed: _load,
            child: const Text('Retry'),
          ),
      ],
    );
  }
}
