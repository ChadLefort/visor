import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

export const checksPreferences = persistedStore({
  key: 'visor:checks:preferences',
  defaults: { wrap: false },
  schema: z.object({ wrap: z.optional(z.boolean()) }),
});
