import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

export type Preferences = {
  vim: boolean;
  notifications: boolean;
  voices: Record<string, boolean>;
  progress: Record<string, boolean>;
  closed: Record<string, boolean>;
  pets: boolean;
};

const BooleansSchema = z.record(z.string(), z.boolean());

export const preferences = persistedStore<Preferences>({
  key: 'visor:preferences:app',
  defaults: { vim: false, notifications: false, voices: {}, progress: {}, closed: {}, pets: true },
  schema: z.partial(
    z.object({
      vim: z.boolean(),
      notifications: z.boolean(),
      voices: BooleansSchema,
      progress: BooleansSchema,
      closed: BooleansSchema,
      pets: z.boolean(),
    }),
  ),
});

export const choose = (field: 'voices' | 'progress' | 'closed', item: string, on: boolean) =>
  preferences.setState((state) => ({ [field]: { ...state[field], [item]: on } }));
