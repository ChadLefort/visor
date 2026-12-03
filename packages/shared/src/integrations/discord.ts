import * as z from 'zod/mini';

import { ConnectionSchema } from './connection';

export const DiscordStatusSchema = z.object({
  connected: z.boolean(),
  bot: z.optional(z.string()),
  home: z.boolean(),
  error: z.optional(z.string()),
});

export type DiscordStatus = z.infer<typeof DiscordStatusSchema>;

export const DiscordSettingsViewSchema = z.object({
  tokenSet: z.boolean(),
  homeChannel: z.optional(z.string()),
  status: z.optional(DiscordStatusSchema),
  connection: ConnectionSchema,
});

export type DiscordSettingsView = z.infer<typeof DiscordSettingsViewSchema>;

const SNOWFLAKE = /^\d{17,20}$/;
const TOKEN = /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/;

/**
 * What Settings saves. The token is sent only when replacing it; leaving it out keeps the saved
 * one and `removeToken` disconnects the bot.
 */
export const DiscordUpdateSchema = z.strictObject({
  token: z.optional(z.string().check(z.trim(), z.regex(TOKEN))),
  homeChannel: z.optional(z.string().check(z.regex(SNOWFLAKE))),
  removeToken: z.optional(z.boolean()),
});

export type DiscordUpdate = z.infer<typeof DiscordUpdateSchema>;
