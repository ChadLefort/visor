import { type VaultUpdate, VaultUpdateSchema } from '@visor/shared/integrations/vault';
import { parseRequest } from '@visor/shared/responses';
import * as z from 'zod';

import { readConnectorSecret, secretsAtOrigin } from '@/server/connectors/secrets';
import type { SecretRow } from '@/server/database/secret-rows';

/**
 * The agent's own Vaultwarden account: where it is, its API key and master password, and the
 * collection it shares with the owner. The secrets are never sent to the page or the model.
 */
export type VaultConfig = {
  url?: string;
  clientId?: string;
  clientSecret?: string;
  password?: string;
  collection?: string;
};

export type VaultConfigStore = {
  read: () => Promise<VaultConfig>;
  write: (config: VaultConfig) => Promise<void>;
};

const text = (value?: string) => value?.trim() || undefined;

const storedText = z.string().min(1).optional();

const StoredVaultSchema = z.object({
  url: storedText,
  clientId: storedText,
  clientSecret: storedText,
  password: storedText,
  collection: storedText,
});

export const createVaultConfigStore = (row: SecretRow): VaultConfigStore => ({
  read: () => readConnectorSecret(row, StoredVaultSchema, {}),
  write: (config) => row.write(config),
});

export const vaultReady = (
  config: VaultConfig,
): config is Required<Pick<VaultConfig, 'url' | 'clientId' | 'clientSecret' | 'password'>> &
  VaultConfig => Boolean(config.url && config.clientId && config.clientSecret && config.password);

export const parseVaultUpdate = (input: unknown) =>
  parseRequest(
    VaultUpdateSchema,
    input,
    "Provide the Vaultwarden address and the agent account's API key and master password.",
  );

/** Leaving a secret out keeps the saved one; `remove` disconnects the vault. */
export const applyVaultUpdate = (current: VaultConfig, value: VaultUpdate): VaultConfig => {
  if (!('url' in value)) return {};

  const url = new URL(value.url).origin;

  const kept = secretsAtOrigin(current, url);
  const clientId = text(value.clientId) ?? current.clientId;
  const clientSecret = text(value.clientSecret) ?? kept.clientSecret;
  // A master password may begin or end with a space, so it's kept exactly as typed.
  const password = value.password || kept.password;

  const collection = value.collection === undefined ? current.collection : text(value.collection);

  return {
    url,
    ...(clientId ? { clientId } : {}),
    ...(clientSecret ? { clientSecret } : {}),
    ...(password ? { password } : {}),
    ...(collection ? { collection } : {}),
  };
};
