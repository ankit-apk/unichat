import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';

class CastStrip extends StatelessWidget {
  const CastStrip({super.key, required this.labels});

  final List<String> labels;

  @override
  Widget build(BuildContext context) {
    if (labels.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Text(
        '${labels.join(' → ')} · Isolated until Apply',
        textAlign: TextAlign.center,
        style: GoogleFonts.outfit(
          fontSize: 12,
          height: 1.35,
          color: context.uni.mutedStrong,
        ),
      ),
    );
  }
}
