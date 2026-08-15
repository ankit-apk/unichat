import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_theme.dart';

/// Indigo rounded-square mark with a white **U** — the UniChat logo.
class UniLogo extends StatelessWidget {
  const UniLogo({super.key, this.size = 28});

  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: context.uni.accent,
          borderRadius: BorderRadius.circular(size * 0.22),
        ),
        child: Center(
          child: Text(
            'U',
            style: GoogleFonts.outfit(
              fontWeight: FontWeight.w800,
              fontSize: size * 0.43,
              height: 1,
              color: Colors.white,
              letterSpacing: 0,
            ),
          ),
        ),
      ),
    );
  }
}

/// Logo plus **UNICHAT** wordmark (sidebar header).
class UniBrand extends StatelessWidget {
  const UniBrand({super.key, this.logoSize = 28});

  final double logoSize;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        UniLogo(size: logoSize),
        SizedBox(width: logoSize * 0.28),
        Text(
          'UNICHAT',
          style: GoogleFonts.outfit(
            fontSize: logoSize * 0.46,
            fontWeight: FontWeight.w800,
            letterSpacing: 0.06,
            color: context.uni.text,
          ),
        ),
      ],
    );
  }
}
