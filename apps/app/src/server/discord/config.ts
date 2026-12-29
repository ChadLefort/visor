import type { DiscordUpdate } from '@visor/shared/integrations/discord';
import * as z from 'zod';

import { connectorStore } from '~/server/connectors/secrets';
import type { SecretRow } from '~/server/database/secret-rows';

export type DiscordConfig = { token?: string; homeChannel?: string };

export type DiscordConfigStore = {
  read: () => Promise<DiscordConfig>;
  write: (config: DiscordConfig) => Promise<void>;
};

const StoredDiscordSchema = z.object({
  token: z.string().optional(),
  homeChannel: z.string().optional(),
});

export const applyDiscordUpdate = (
  current: DiscordConfig,
  { token, homeChannel, removeToken }: DiscordUpdate,
): DiscordConfig => {
  const kept = removeToken ? undefined : (token ?? current.token);

  return {
    ...(kept ? { token: kept } : {}),
    ...(homeChannel ? { homeChannel } : {}),
  };
};

export const createDiscordConfigStore = (row: SecretRow): DiscordConfigStore =>
  connectorStore(row, StoredDiscordSchema, () => ({}));
