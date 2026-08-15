import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Design tokens mirrored from `src/ui/styles.css` (dark + light).
@immutable
class UniPalette extends ThemeExtension<UniPalette> {
  const UniPalette({
    required this.bg,
    required this.bgElevated,
    required this.panel,
    required this.panelSoft,
    required this.panelHover,
    required this.panelActive,
    required this.border,
    required this.borderSoft,
    required this.borderStrong,
    required this.text,
    required this.textSoft,
    required this.muted,
    required this.mutedStrong,
    required this.accent,
    required this.accentSoft,
    required this.success,
    required this.danger,
    required this.warning,
    required this.teal,
    required this.inputBg,
    required this.composerBg,
    required this.userMsgBg,
    required this.systemBg,
  });

  final Color bg;
  final Color bgElevated;
  final Color panel;
  final Color panelSoft;
  final Color panelHover;
  final Color panelActive;
  final Color border;
  final Color borderSoft;
  final Color borderStrong;
  final Color text;
  final Color textSoft;
  final Color muted;
  final Color mutedStrong;
  final Color accent;
  final Color accentSoft;
  final Color success;
  final Color danger;
  final Color warning;
  final Color teal;
  final Color inputBg;
  final Color composerBg;
  final Color userMsgBg;
  final Color systemBg;

  static const leftW = 268.0;
  static const rightW = 280.0;
  static const radius = 8.0;
  static const radiusLg = 12.0;
  static const radiusXl = 16.0;
  static const radiusPill = 999.0;

  /// Web send control (`--accent-gradient` in `src/ui/styles.css`).
  static const sendGradient = [Color(0xFF6366F1), Color(0xFF8B5CF6)];

  /// Web dark tokens (`html[data-theme="dark"]`).
  static const dark = UniPalette(
    bg: Color(0xFF0C0D12),
    bgElevated: Color(0xFF12141C),
    panel: Color(0xFF161822),
    panelSoft: Color(0xFF14161F),
    panelHover: Color(0xFF1E212F),
    panelActive: Color(0xFF25293A),
    border: Color(0x14FFFFFF),
    borderSoft: Color(0x0DFFFFFF),
    borderStrong: Color(0x24FFFFFF),
    text: Color(0xFFF8FAFC),
    textSoft: Color(0xFFE2E8F0),
    muted: Color(0xFF94A3B8),
    mutedStrong: Color(0xFFCBD5E1),
    accent: Color(0xFF6366F1),
    accentSoft: Color(0x296366F1),
    success: Color(0xFF10B981),
    danger: Color(0xFFF43F5E),
    warning: Color(0xFFF59E0B),
    teal: Color(0xFF06B6D4),
    inputBg: Color(0xFF11131A),
    composerBg: Color(0xFF141620),
    userMsgBg: Color(0xFF1E2230),
    systemBg: Color(0xFF141620),
  );

  /// Web light tokens (`html[data-theme="light"]`).
  static const light = UniPalette(
    bg: Color(0xFFF5F5F5),
    bgElevated: Color(0xFFFFFFFF),
    panel: Color(0xFFFFFFFF),
    panelSoft: Color(0xFFF0F0F0),
    panelHover: Color(0xFFEBEBEB),
    panelActive: Color(0xFFE4E4E4),
    border: Color(0x12000000),
    borderSoft: Color(0x0A000000),
    borderStrong: Color(0x1A000000),
    text: Color(0xFF111111),
    textSoft: Color(0xFF1A1A1A),
    muted: Color(0x6B000000),
    mutedStrong: Color(0x99000000),
    accent: Color(0xFF3668A1),
    accentSoft: Color(0x1A3668A1),
    success: Color(0xFF1A7F37),
    danger: Color(0xFFCF222E),
    warning: Color(0xFF9A6700),
    teal: Color(0xFF1B7C83),
    inputBg: Color(0xFFFFFFFF),
    composerBg: Color(0xFFFFFFFF),
    userMsgBg: Color(0xFFEBEBEB),
    systemBg: Color(0xFFF0F0F0),
  );

  @override
  UniPalette copyWith({
    Color? bg,
    Color? bgElevated,
    Color? panel,
    Color? panelSoft,
    Color? panelHover,
    Color? panelActive,
    Color? border,
    Color? borderSoft,
    Color? borderStrong,
    Color? text,
    Color? textSoft,
    Color? muted,
    Color? mutedStrong,
    Color? accent,
    Color? accentSoft,
    Color? success,
    Color? danger,
    Color? warning,
    Color? teal,
    Color? inputBg,
    Color? composerBg,
    Color? userMsgBg,
    Color? systemBg,
  }) {
    return UniPalette(
      bg: bg ?? this.bg,
      bgElevated: bgElevated ?? this.bgElevated,
      panel: panel ?? this.panel,
      panelSoft: panelSoft ?? this.panelSoft,
      panelHover: panelHover ?? this.panelHover,
      panelActive: panelActive ?? this.panelActive,
      border: border ?? this.border,
      borderSoft: borderSoft ?? this.borderSoft,
      borderStrong: borderStrong ?? this.borderStrong,
      text: text ?? this.text,
      textSoft: textSoft ?? this.textSoft,
      muted: muted ?? this.muted,
      mutedStrong: mutedStrong ?? this.mutedStrong,
      accent: accent ?? this.accent,
      accentSoft: accentSoft ?? this.accentSoft,
      success: success ?? this.success,
      danger: danger ?? this.danger,
      warning: warning ?? this.warning,
      teal: teal ?? this.teal,
      inputBg: inputBg ?? this.inputBg,
      composerBg: composerBg ?? this.composerBg,
      userMsgBg: userMsgBg ?? this.userMsgBg,
      systemBg: systemBg ?? this.systemBg,
    );
  }

  @override
  UniPalette lerp(ThemeExtension<UniPalette>? other, double t) {
    if (other is! UniPalette) return this;
    Color l(Color a, Color b) => Color.lerp(a, b, t)!;
    return UniPalette(
      bg: l(bg, other.bg),
      bgElevated: l(bgElevated, other.bgElevated),
      panel: l(panel, other.panel),
      panelSoft: l(panelSoft, other.panelSoft),
      panelHover: l(panelHover, other.panelHover),
      panelActive: l(panelActive, other.panelActive),
      border: l(border, other.border),
      borderSoft: l(borderSoft, other.borderSoft),
      borderStrong: l(borderStrong, other.borderStrong),
      text: l(text, other.text),
      textSoft: l(textSoft, other.textSoft),
      muted: l(muted, other.muted),
      mutedStrong: l(mutedStrong, other.mutedStrong),
      accent: l(accent, other.accent),
      accentSoft: l(accentSoft, other.accentSoft),
      success: l(success, other.success),
      danger: l(danger, other.danger),
      warning: l(warning, other.warning),
      teal: l(teal, other.teal),
      inputBg: l(inputBg, other.inputBg),
      composerBg: l(composerBg, other.composerBg),
      userMsgBg: l(userMsgBg, other.userMsgBg),
      systemBg: l(systemBg, other.systemBg),
    );
  }
}

extension UniPaletteX on BuildContext {
  UniPalette get uni =>
      Theme.of(this).extension<UniPalette>() ?? UniPalette.dark;
}

abstract final class AppTheme {
  static ThemeData get dark => _build(Brightness.dark, UniPalette.dark);

  static ThemeData get light => _build(Brightness.light, UniPalette.light);

  static ThemeData _build(Brightness brightness, UniPalette p) {
    final baseText = brightness == Brightness.dark
        ? ThemeData.dark().textTheme
        : ThemeData.light().textTheme;
    final outfit = GoogleFonts.outfitTextTheme(baseText);
    final base = ThemeData(
      useMaterial3: true,
      brightness: brightness,
      scaffoldBackgroundColor: p.bg,
      extensions: [p],
      colorScheme: ColorScheme(
        brightness: brightness,
        primary: p.accent,
        onPrimary: brightness == Brightness.dark ? p.text : Colors.white,
        secondary: p.teal,
        onSecondary: brightness == Brightness.dark ? p.text : Colors.white,
        surface: p.panel,
        onSurface: p.text,
        error: p.danger,
        onError: Colors.white,
        outline: p.border,
      ),
      textTheme: outfit.apply(bodyColor: p.text, displayColor: p.text),
    );

    return base.copyWith(
      dividerColor: p.border,
      appBarTheme: AppBarTheme(
        backgroundColor: p.bg,
        foregroundColor: p.text,
        elevation: 0,
        scrolledUnderElevation: 0,
        titleTextStyle: GoogleFonts.outfit(
          fontSize: 15,
          fontWeight: FontWeight.w600,
          color: p.text,
        ),
      ),
      cardTheme: CardThemeData(
        color: p.panel,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(UniPalette.radiusLg),
          side: BorderSide(color: p.border),
        ),
      ),
      chipTheme: base.chipTheme.copyWith(
        backgroundColor: p.panelSoft,
        side: BorderSide(color: p.border),
        labelStyle: GoogleFonts.outfit(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: p.textSoft,
        ),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        shape: StadiumBorder(side: BorderSide(color: p.border)),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: p.panel,
        surfaceTintColor: Colors.transparent,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: p.inputBg,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        hintStyle: GoogleFonts.outfit(fontSize: 14, color: p.muted),
        labelStyle: GoogleFonts.outfit(fontSize: 13, color: p.mutedStrong),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(UniPalette.radiusLg),
          borderSide: BorderSide(color: p.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(UniPalette.radiusLg),
          borderSide: BorderSide(color: p.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(UniPalette.radiusLg),
          borderSide: BorderSide(color: p.accent),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: p.accent,
          foregroundColor: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(UniPalette.radiusPill),
          ),
          textStyle: GoogleFonts.outfit(
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(foregroundColor: p.mutedStrong),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          foregroundColor: p.mutedStrong,
          hoverColor: p.panelHover,
        ),
      ),
      dropdownMenuTheme: DropdownMenuThemeData(
        menuStyle: MenuStyle(
          backgroundColor: WidgetStatePropertyAll(p.panel),
        ),
      ),
    );
  }
}


