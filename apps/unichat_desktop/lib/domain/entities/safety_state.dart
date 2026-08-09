/// Compact safety labels under the composer (docs/UX.md).
enum SafetyState {
  ready,
  readOnly,
  workingInIsolation,
  readyToApply,
  applied,
  needsAttention,
  paused;

  String get label => switch (this) {
        SafetyState.ready => 'Ready',
        SafetyState.readOnly => 'Read-only',
        SafetyState.workingInIsolation => 'Working in isolation',
        SafetyState.readyToApply => 'Ready to apply',
        SafetyState.applied => 'Applied',
        SafetyState.needsAttention => 'Needs attention',
        SafetyState.paused => 'Paused',
      };
}
