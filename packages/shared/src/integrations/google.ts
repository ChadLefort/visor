import * as z from 'zod/mini';

import { ConnectionSchema } from './connection';

export const GoogleStatusSchema = z.object({
  connected: z.boolean(),
  account: z.optional(z.string()),
  /** Google's own scope names, like `gmail.modify`, without the URL in front. */
  scopes: z.optional(z.array(z.string())),
  error: z.optional(z.string()),
});

export type GoogleStatus = z.infer<typeof GoogleStatusSchema>;

export const GoogleSettingsViewSchema = z.object({
  credentialsSet: z.boolean(),
  status: z.optional(GoogleStatusSchema),
  connection: ConnectionSchema,
  facts: z.array(z.string()),
});

export type GoogleSettingsView = z.infer<typeof GoogleSettingsViewSchema>;

export const GoogleUpdateSchema = z.union([
  z.strictObject({ remove: z.literal(true) }),
  z.strictObject({ credentials: z.string() }),
]);

export type GoogleUpdate = z.infer<typeof GoogleUpdateSchema>;
