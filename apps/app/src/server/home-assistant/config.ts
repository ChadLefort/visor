import {
  type HomeAssistantUpdate,
  HomeAssistantUpdateSchema,
  type VoicePeRing,
  VoicePeRingSchema,
} from '@visor/shared/integrations/home-assistant';
import { parseRequest } from '@visor/shared/responses';
import { type AgentSettings, AgentSettingsSchema } from '@visor/shared/types';
import * as z from 'zod';
import * as mini from 'zod/mini';

import { createBearerKey } from '~/server/auth/key-hash';
import { readConnectorSecret, secretsAtOrigin } from '~/server/connectors/secrets';
import type { SecretRow } from '~/server/database/secret-rows';

/**
 * Where Home Assistant is and the long-lived token Visor uses with it. The voice key is the one Home
 * Assistant presents back; only its hash is kept. `model` and `fast` are what its chats start on.
 */
export type HomeAssistantConfig = {
  url?: string;
  token?: string;
  voiceKeyHash?: string;
  model?: AgentSettings;
  fast?: boolean;
  /** How Voice PE light rings follow the theme; unset is `VOICE_PE_RING_DEFAULT`. */
  voicePe?: VoicePeRing;
};

export type HomeAssistantConfigStore = {
  read: () => Promise<HomeAssistantConfig>;
  write: (config: HomeAssistantConfig) => Promise<void>;
};

const storedText = z.string().min(1).optional();

const StoredHomeAssistantSchema = z.object({
  url: storedText,
  token: storedText,
  voiceKeyHash: storedText,
  model: mini.optional(AgentSettingsSchema),
  fast: z.boolean().optional(),
  voicePe: mini.optional(VoicePeRingSchema),
});

export const createHomeAssistantConfigStore = (row: SecretRow): HomeAssistantConfigStore => ({
  read: () => readConnectorSecret(row, StoredHomeAssistantSchema, {}),
  write: (config) => row.write(config),
});

export const parseHomeAssistantUpdate = (input: unknown) =>
  parseRequest(
    HomeAssistantUpdateSchema,
    input,
    'Provide the Home Assistant address and a long-lived access token from your Home Assistant profile.',
  );

/** Leaving the token out keeps the saved one; `removeToken` disconnects Visor from the home. */
export const applyHomeAssistantUpdate = (
  current: HomeAssistantConfig,
  input: HomeAssistantUpdate,
): HomeAssistantConfig => {
  const url = new URL(input.url).origin;
  const kept = secretsAtOrigin(current, url).token;
  const token = input.removeToken ? undefined : (input.token?.trim() ?? kept);
  // `null` goes back to Pi's default model; leaving it out keeps the saved one.
  const model = input.model === undefined ? current.model : (input.model ?? undefined);
  const fast = input.fast ?? current.fast;
  const voicePe = input.voicePe ?? current.voicePe;

  return {
    url,
    ...(token ? { token } : {}),
    ...(current.voiceKeyHash ? { voiceKeyHash: current.voiceKeyHash } : {}),
    ...(model ? { model } : {}),
    ...(fast ? { fast } : {}),
    ...(voicePe ? { voicePe } : {}),
  };
};

/** A new key for Home Assistant's voice integration; it's shown once and only its hash is kept. */
export const createVoiceKey = () => createBearerKey('vsv');
