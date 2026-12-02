import { DiscordUpdateSchema } from '@visor/shared/integrations/discord';
import type { DiscordUpdate } from '@visor/shared/integrations/discord';
import { parseRequest } from '@visor/shared/responses';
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

export const parseDiscordUpdate = (input: unknown) =>
  parseRequest(
    DiscordUpdateSchema,
    input,
    'Provide a bot token from the Discord developer portal and an optional channel ID, which is 17 to 20 digits.',
  );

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
