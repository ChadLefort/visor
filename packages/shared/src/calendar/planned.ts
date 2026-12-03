import * as z from 'zod/mini';

import { CalendarDateSchema } from './calendar';
import type { CalendarColor } from './calendar-sources';

const PLANNED = { id: z.string(), title: z.string(), day: CalendarDateSchema, at: z.string() };

export const PlannedItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...PLANNED, kind: z.literal('todo'), todo: z.string() }),
  z.strictObject({ ...PLANNED, kind: z.literal('snoozed'), chat: z.string() }),
  z.strictObject({
    ...PLANNED,
    kind: z.literal('run'),
    cron: z.string(),
    runs: z.optional(z.strictObject({ times: z.array(z.string()), label: z.string() })),
  }),
]);

export type PlannedItem = z.infer<typeof PlannedItemSchema>;

export const PlannedItemsSchema = z.array(PlannedItemSchema);

export const PLANNED_KINDS = {
  todo: { label: 'Due todo', color: 'yellow' },
  snoozed: { label: 'Wakes', color: 'purple' },
  run: { label: 'Agent run', color: 'teal' },
} as const satisfies Record<PlannedItem['kind'], { label: string; color: CalendarColor }>;
