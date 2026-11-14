import { hasFields, isBoolean, persistedStore } from '@visor/ui/state/persisted';

export const checksPreferences = persistedStore({
  key: 'visor:checks:preferences',
  defaults: { wrap: false },
  accept: (value): value is { wrap: boolean } => hasFields(value, { wrap: isBoolean }),
});
