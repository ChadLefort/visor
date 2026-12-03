import * as z from 'zod/mini';

import { CalendarDateSchema } from './calendar';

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
