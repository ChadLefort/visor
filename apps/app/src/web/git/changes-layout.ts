import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

export const changesLayout = persistedStore<{ layout: 'tree' | 'list' }>({
  key: 'visor:git:changes',
  defaults: { layout: 'tree' },
  schema: z.object({ layout: z.enum(['tree', 'list']) }),
});
