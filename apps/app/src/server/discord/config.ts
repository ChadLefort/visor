import { type DiscordUpdate, DiscordUpdateSchema } from '@visor/shared/integrations/discord';
import { parseRequest } from '@visor/shared/responses';
import * as z from 'zod';

import { readConnectorSecret } from '@/server/connectors/secrets';
import type { SecretRow } from '@/server/database/secret-rows';

/** The bot's token and who may use it, saved in Settings. The token never leaves the backend. */
export type DiscordConfig = { token?: string; allowedUsers: string[]; homeChannel?: string };

export type DiscordConfigStore = {
  read: () => Promise<DiscordConfig>;
  write: (config: DiscordConfig) => Promise<void>;
};

const StoredDiscordSchema = z.object({
  token: z.string().optional(),
  allowedUsers: z.array(z.string()),
  homeChannel: z.string().optional(),
});

export const parseDiscordUpdate = (input: unknown) =>
  parseRequest(
    DiscordUpdateSchema,
    input,
    'Provide a bot token from the Discord developer portal, Discord user IDs and an optional channel ID. IDs are 17 to 20 digits.',
  );

export const applyDiscordUpdate = (
  current: DiscordConfig,
  { token, allowedUsers, homeChannel, removeToken }: DiscordUpdate,
): DiscordConfig => {
  const kept = removeToken ? undefined : (token ?? current.token);

  return {
    ...(kept ? { token: kept } : {}),
    allowedUsers: [...new Set(allowedUsers)],
    ...(homeChannel ? { homeChannel } : {}),
  };
};

export const createDiscordConfigStore = (row: SecretRow): DiscordConfigStore => ({
  read: () => readConnectorSecret(row, StoredDiscordSchema, { allowedUsers: [] }),
  write: (config) => row.write(config),
});
