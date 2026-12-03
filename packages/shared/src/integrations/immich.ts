import * as z from 'zod/mini';

import { WebUrlSchema } from '../wire';
import { ConnectionSchema } from './connection';

export const ImmichStatusSchema = z.object({
  connected: z.boolean(),
  albums: z.optional(z.number()),
  error: z.optional(z.string()),
});

export type ImmichStatus = z.infer<typeof ImmichStatusSchema>;

export const ImmichSettingsViewSchema = z.object({
  url: z.optional(z.string()),
  keySet: z.boolean(),
  status: z.optional(ImmichStatusSchema),
  connection: ConnectionSchema,
  facts: z.array(z.string()),
});

export type ImmichSettingsView = z.infer<typeof ImmichSettingsViewSchema>;

export const ImmichUpdateSchema = z.union([
  z.strictObject({ remove: z.literal(true) }),
  z.strictObject({
    url: WebUrlSchema,
    key: z.optional(z.string().check(z.trim(), z.minLength(20), z.maxLength(200))),
  }),
]);

export type ImmichUpdate = z.infer<typeof ImmichUpdateSchema>;
