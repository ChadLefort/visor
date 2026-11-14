import * as z from 'zod/mini';

import { WebUrlSchema } from '../wire';

/** Whether Visor reached Immich with the saved key, and how many albums it can see. */
export const ImmichStatusSchema = z.object({
  connected: z.boolean(),
  albums: z.optional(z.number()),
  error: z.optional(z.string()),
});

export type ImmichStatus = z.infer<typeof ImmichStatusSchema>;

/** Immich as Connectors shows it: whether an API key is saved, never the key. */
export const ImmichSettingsViewSchema = z.object({
  url: z.optional(z.string()),
  keySet: z.boolean(),
  status: z.optional(ImmichStatusSchema),
});

export type ImmichSettingsView = z.infer<typeof ImmichSettingsViewSchema>;

/** What Connectors saves. Leaving the key out keeps the saved one; `remove` disconnects Immich. */
export const ImmichUpdateSchema = z.union([
  z.strictObject({ remove: z.literal(true) }),
  z.strictObject({
    url: WebUrlSchema,
    key: z.optional(z.string().check(z.trim(), z.minLength(20), z.maxLength(200))),
  }),
]);

export type ImmichUpdate = z.infer<typeof ImmichUpdateSchema>;
