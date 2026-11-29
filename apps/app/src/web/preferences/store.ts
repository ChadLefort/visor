import { hasFields, isBoolean, isRecordOf, persistedStore } from '@visor/ui/state/persisted';

export type Preferences = {
  /** Vim mode as this device last had it. The owner's choice lives on the server; this follows it. */
  vim: boolean;
  notifications: boolean;
  voices: Record<string, boolean>;
  progress: Record<string, boolean>;
  closed: Record<string, boolean>;
  pets: boolean;
};

const isBooleans = (value: unknown) => isRecordOf(value, isBoolean);

export const preferences = persistedStore<Preferences>({
  key: 'visor:preferences:app',
  defaults: { vim: false, notifications: false, voices: {}, progress: {}, closed: {}, pets: true },
  accept: (value): value is Preferences =>
    hasFields<Preferences>(value, {
      vim: isBoolean,
      notifications: isBoolean,
      voices: isBooleans,
      progress: isBooleans,
      closed: isBooleans,
      pets: isBoolean,
    }),
});

export const choose = (field: 'voices' | 'progress' | 'closed', item: string, on: boolean) =>
  preferences.setState((state) => ({ [field]: { ...state[field], [item]: on } }));
