import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Design tokens mirrored from `src/ui/styles.css` (dark theme).
abstract final class UniColors {
  static const bg = Color(0xFF111111);
  static const bgElevated = Color(0xFF171717);
  static const panel = Color(0xFF1C1C1C);
  static const panelSoft = Color(0xFF171717);
  static const panelHover = Color(0xFF242424);
  static const panelActive = Color(0xFF2A2A2A);

  static const border = Color(0x1FFFFFFF); // #ffffff12
  static const borderSoft = Color(0x0DFFFFFF);
  static const borderStrong = Color(0x1AFFFFFF);

  static const text = Color(0xFFF5F5F5);
  static const textSoft = Color(0xFFE8E8E8);
  static const muted = Color(0x66FFFFFF);
  static const mutedStrong = Color(0x99FFFFFF);

  static const accent = Color(0xFF3668A1);
  static const accentSoft = Color(0x2E3668A1);
  static const accentRing = Color(0x523668A1);

  static const success = Color(0xFF3FB950);
  static const danger = Color(0xFFF85149);
  static const warning = Color(0xFFD29922);
  static const teal = Color(0xFF39C5CF);

  static const inputBg = Color(0xFF141414);
  static const composerBg = Color(0xFF1A1A1A);
  static const userMsgBg = Color(0xFF242424);
  static const systemBg = Color(0xFF1A1A1A);

  static const leftW = 268.0;
  static const rightW = 280.0;
  static const radius = 8.0;
  static const radiusLg = 12.0;
  static const radiusPill = 999.0;
}

abstract final class AppTheme {
  static ThemeData get dark {
    final outfit = GoogleFonts.outfitTextTheme(ThemeData.dark().textTheme);
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: UniColors.bg,
      colorScheme: const ColorScheme.dark(
        surface: UniColors.panel,
        primary: UniColors.accent,
        secondary: UniColors.teal,
        onSurface: UniColors.text,
        onPrimary: UniColors.text,
        outline: UniColors.border,
        error: UniColors.danger,
      ),
      textTheme: outfit.apply(
        bodyColor: UniColors.text,
        displayColor: UniColors.text,
      ),
    );

    return base.copyWith(
      dividerColor: UniColors.border,
      appBarTheme: AppBarTheme(
        backgroundColor: UniColors.bg,
        foregroundColor: UniColors.text,
        elevation: 0,
        scrolledUnderElevation: 0,
        titleTextStyle: GoogleFonts.outfit(
          fontSize: 15,
          fontWeight: FontWeight.w600,
          color: UniColors.text,
        ),
      ),
      cardTheme: CardThemeData(
        color: UniColors.panel,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(UniColors.radiusLg),
          side: const BorderSide(color: UniColors.border),
        ),
      ),
      chipTheme: base.chipTheme.copyWith(
        backgroundColor: UniColors.panelSoft,
        side: const BorderSide(color: UniColors.border),
        labelStyle: GoogleFonts.outfit(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: UniColors.textSoft,
        ),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        shape: StadiumBorder(
          side: const BorderSide(color: UniColors.border),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: UniColors.inputBg,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        hintStyle: GoogleFonts.outfit(
          fontSize: 14,
          color: UniColors.muted,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(UniColors.radiusLg),
          borderSide: const BorderSide(color: UniColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(UniColors.radiusLg),
          borderSide: const BorderSide(color: UniColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(UniColors.radiusLg),
          borderSide: const BorderSide(color: UniColors.accent),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: UniColors.accent,
          foregroundColor: UniColors.text,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(UniColors.radiusPill),
          ),
          textStyle: GoogleFonts.outfit(
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          foregroundColor: UniColors.mutedStrong,
          hoverColor: UniColors.panelHover,
        ),
      ),
    );
  }
}
