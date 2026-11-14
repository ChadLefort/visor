import { hasFields, isBoolean, isRecordOf, persistedStore } from '@visor/ui/state/persisted';

/** The app's choices on this device that aren't about its layout or the editor. */
export type Preferences = {
  /** Vim mode as this device last had it. The owner's choice lives on the server; this follows it. */
  vim: boolean;
  notifications: boolean;
  /** What `/voice` last chose in each conversation where it ran here. */
  voices: Record<string, boolean>;
  /** Which kinds of progress section, like todos or agents, are open under their heading. */
  progress: Record<string, boolean>;
  /** Which progress sections the owner closed with their X, until `/progress` brings them back. */
  closed: Record<string, boolean>;
  /** Whether working conversations show their animated pet rather than a spinner. */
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
