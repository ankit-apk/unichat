import 'package:equatable/equatable.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _kThemeModeKey = 'unichat.themeMode';

class ThemeState extends Equatable {
  const ThemeState({this.mode = ThemeMode.dark});

  final ThemeMode mode;

  bool get isDark => mode == ThemeMode.dark;
  bool get isLight => mode == ThemeMode.light;

  @override
  List<Object?> get props => [mode];
}

/// Persisted light/dark mode — mirrors web `data-theme` toggle.
class ThemeCubit extends Cubit<ThemeState> {
  ThemeCubit() : super(const ThemeState());

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_kThemeModeKey);
    if (raw == 'light') {
      emit(const ThemeState(mode: ThemeMode.light));
    } else if (raw == 'system') {
      emit(const ThemeState(mode: ThemeMode.system));
    } else {
      emit(const ThemeState(mode: ThemeMode.dark));
    }
  }

  Future<void> setMode(ThemeMode mode) async {
    emit(ThemeState(mode: mode));
    final prefs = await SharedPreferences.getInstance();
    final raw = switch (mode) {
      ThemeMode.light => 'light',
      ThemeMode.system => 'system',
      ThemeMode.dark => 'dark',
    };
    await prefs.setString(_kThemeModeKey, raw);
  }

  Future<void> toggle() async {
    final next =
        state.mode == ThemeMode.light ? ThemeMode.dark : ThemeMode.light;
    await setMode(next);
  }
}
