import 'package:flutter/material.dart';

/// Dark-first shell aligned with UniChat web chrome.
abstract final class AppTheme {
  static const _bg = Color(0xFF0C0E12);
  static const _panel = Color(0xFF14181F);
  static const _border = Color(0xFF2A3140);
  static const _text = Color(0xFFE8ECF4);
  static const _muted = Color(0xFF8B95A8);
  static const _accent = Color(0xFF60A5FA);
  static const _teal = Color(0xFF2DD4BF);

  static ThemeData get dark {
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      colorScheme: const ColorScheme.dark(
        surface: _panel,
        primary: _accent,
        secondary: _teal,
        onSurface: _text,
        outline: _border,
      ),
      scaffoldBackgroundColor: _bg,
      fontFamily: 'SF Pro Text',
    );
    return base.copyWith(
      appBarTheme: const AppBarTheme(
        backgroundColor: _panel,
        foregroundColor: _text,
        elevation: 0,
        centerTitle: false,
      ),
      cardTheme: CardThemeData(
        color: _panel,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: const BorderSide(color: _border),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: _bg,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: _border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: _border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: _accent),
        ),
        hintStyle: const TextStyle(color: _muted),
      ),
      dividerColor: _border,
      textTheme: base.textTheme.apply(
        bodyColor: _text,
        displayColor: _text,
      ),
    );
  }
}
