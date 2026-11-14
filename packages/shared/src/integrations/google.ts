import * as z from 'zod/mini';

/** Whether Visor reached the agent's Google account, and what the saved login lets it use. */
export const GoogleStatusSchema = z.object({
  connected: z.boolean(),
  account: z.optional(z.string()),
  /** Google's own scope names, like `gmail.modify`, without the URL in front. */
  scopes: z.optional(z.array(z.string())),
  error: z.optional(z.string()),
});

export type GoogleStatus = z.infer<typeof GoogleStatusSchema>;

/** Google as Connectors shows it: whether a login is saved, never the login. */
export const GoogleSettingsViewSchema = z.object({
  credentialsSet: z.boolean(),
  status: z.optional(GoogleStatusSchema),
});

export type GoogleSettingsView = z.infer<typeof GoogleSettingsViewSchema>;

/** `credentials` is the pasted export; `remove` disconnects the account. */
export const GoogleUpdateSchema = z.union([
  z.strictObject({ remove: z.literal(true) }),
  z.strictObject({ credentials: z.string() }),
]);

export type GoogleUpdate = z.infer<typeof GoogleUpdateSchema>;
