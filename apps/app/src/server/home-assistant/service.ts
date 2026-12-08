import {
  HomeAssistantSetupCodeSchema,
  VOICE_PE_RING_DEFAULT,
  VoiceRequestSchema,
} from '@visor/shared/integrations/home-assistant';
import type {
  HomeAssistantSettingsView,
  HomeAssistantStatus,
  HomeAssistantUpdate,
  VoiceSetup,
} from '@visor/shared/integrations/home-assistant';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import type { AgentSettings } from '@visor/shared/types';

import { bearerMatches } from '~/server/auth/key-hash';
import { checkChosenModel } from '~/server/chats/chosen-model';
import { connected, failing, NOT_SET_UP } from '~/server/connectors/connection';

import type { HomeAssistantClient } from './client';
import { applyHomeAssistantUpdate, createVoiceKey } from './config';
import type { HomeAssistantConfigStore } from './config';
import type { Voice } from './voice';

export type LanAddress = { url: string; fingerprint: string };

// Pairing sends `check` to confirm Visor is reachable and knows the key, without starting a chat.
const parseVoiceRequest = (input: unknown) => {
  const request = parseRequest(VoiceRequestSchema, input, 'Send what was said as `text`.');

  return 'text' in request ? request : undefined;
};

type ServiceOptions = {
  config: HomeAssistantConfigStore;
  client: HomeAssistantClient;
  voice: Voice;
  address: () => LanAddress | undefined;
  checkModel: (model: AgentSettings) => Promise<AgentSettings>;
  applyAgent: () => Promise<void>;
};

const readStatus = async (
  client: HomeAssistantClient,
): Promise<HomeAssistantStatus | undefined> => {
  if (!(await client.configured())) return undefined;

  try {
    const info = await client.info({ fresh: true });

    return {
      connected: true,
      ...(info.location_name ? { location: info.location_name } : {}),
      ...(info.version ? { version: info.version } : {}),
    };
  } catch (error) {
    return {
      connected: false,
      error: error instanceof Error ? error.message : 'Home Assistant did not answer.',
    };
  }
};

const connectionOf = (tokenSet: boolean, status: HomeAssistantStatus | undefined) => {
  if (!tokenSet || !status) return NOT_SET_UP;

  return status.connected
    ? connected(`Connected to ${status.location ?? 'Home Assistant'}`)
    : failing("Can't reach it");
};

const settingsView = async (
  options: ServiceOptions,
  status: HomeAssistantStatus | undefined,
): Promise<HomeAssistantSettingsView> => {
  const config = await options.config.read();
  const address = options.address()?.url;

  return {
    ...(config.url ? { url: config.url } : {}),
    ...(config.model ? { model: config.model } : {}),
    fast: config.fast === true,
    tokenSet: Boolean(config.token),
    voiceKeySet: Boolean(config.voiceKeyHash),
    voicePe: config.voicePe ?? VOICE_PE_RING_DEFAULT,
    ...(status ? { status } : {}),
    ...(address ? { address } : {}),
    connection: connectionOf(Boolean(config.token), status),
  };
};

const saveConfig = async (options: ServiceOptions, input: HomeAssistantUpdate) => {
  const current = await options.config.read();
  const next = applyHomeAssistantUpdate(current, input);

  if (next.model) next.model = await checkChosenModel(options.checkModel, next.model);

  await options.config.write(next);

  if (!Bun.deepEquals(next.model, current.model) || next.fast !== current.fast) {
    await options.applyAgent();
  }
};

const createVoiceSetup = async (options: ServiceOptions): Promise<VoiceSetup> => {
  const lan = options.address();

  if (!lan) {
    throw new WorkflowControlError(
      'unavailable',
      'Turn on Share on this network first, so Home Assistant can reach Visor.',
    );
  }

  const { key, hash } = createVoiceKey();

  const setup = HomeAssistantSetupCodeSchema.parse({
    url: lan.url,
    key,
    fingerprint: lan.fingerprint,
  });

  await options.config.write({ ...(await options.config.read()), voiceKeyHash: hash });

  return { setupCode: Buffer.from(JSON.stringify(setup)).toString('base64url') };
};

/**
 * What answers a voice request with this key, or undefined when the key is wrong, so the route
 * answers 401 without saying more. The key is checked before the request's body is read.
 */
const voiceAnswerer = async (options: ServiceOptions, authorization: string | null) => {
  if (!bearerMatches(authorization, (await options.config.read()).voiceKeyHash)) return undefined;

  return async (input: unknown) => {
    const request = parseVoiceRequest(input);

    return request ? options.voice.ask(request) : { ready: true as const };
  };
};

export const createHomeAssistantService = (options: ServiceOptions) => {
  let status: HomeAssistantStatus | undefined;

  const check = async () => {
    status = await readStatus(options.client);
  };

  const settings = () => settingsView(options, status);

  return {
    start: check,
    status: () => status,
    settings: async () => {
      await check();

      return settings();
    },
    save: async (input: HomeAssistantUpdate) => {
      await saveConfig(options, input);
      await check();

      return settings();
    },
    createVoiceSetup: () => createVoiceSetup(options),
    removeVoiceKey: async () => {
      const { voiceKeyHash: _removed, ...config } = await options.config.read();

      await options.config.write(config);

      return settings();
    },
    voiceFor: (authorization: string | null) => voiceAnswerer(options, authorization),
    voice: async (authorization: string | null, input: unknown) =>
      (await voiceAnswerer(options, authorization))?.(input),
    ask: async (input: unknown) => {
      const request = parseVoiceRequest(input);

      return request && options.voice.ask({ ...request, spoken: true });
    },
  };
};
