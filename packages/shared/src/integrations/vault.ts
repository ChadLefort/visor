import * as z from 'zod/mini';

import { WebUrlSchema } from '../wire';

/** Whether Visor reached the agent's Vaultwarden account, and how many logins it can use. */
export const VaultStatusSchema = z.object({
  connected: z.boolean(),
  account: z.optional(z.string()),
  logins: z.optional(z.number()),
  error: z.optional(z.string()),
});

export type VaultStatus = z.infer<typeof VaultStatusSchema>;

/** Vaultwarden as Connectors shows it: whether its secrets are saved, never the secrets. */
export const VaultSettingsViewSchema = z.object({
  url: z.optional(z.string()),
  clientId: z.optional(z.string()),
  /** The collection new logins go to, so the owner sees them; unset keeps them in the agent's vault. */
  collection: z.optional(z.string()),
  secretSet: z.boolean(),
  passwordSet: z.boolean(),
  status: z.optional(VaultStatusSchema),
});

export type VaultSettingsView = z.infer<typeof VaultSettingsViewSchema>;

/** What Connectors saves. Leaving a secret out keeps the saved one; `remove` disconnects the vault. */
export const VaultUpdateSchema = z.union([
  z.object({ remove: z.literal(true) }),
  z.strictObject({
    url: WebUrlSchema,
    clientId: z.optional(z.string()),
    clientSecret: z.optional(z.string()),
    password: z.optional(z.string()),
    collection: z.optional(z.string()),
    remove: z.optional(z.unknown()),
  }),
]);

export type VaultUpdate = z.input<typeof VaultUpdateSchema>;
