import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';
import { keepValid, parseOrThrow, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { requestExternal, unexpectedAnswer } from '~/server/connectors/external-request';

import type { HomeAssistantConfig } from './config';

const EntityStateSchema = z.looseObject({
  entity_id: z.string(),
  state: z.string(),
  attributes: z.record(z.string(), z.unknown()),
  last_changed: z.optional(z.string()),
});

export type EntityState = z.infer<typeof EntityStateSchema>;

const logger = getLogger(['visor', 'home-assistant', 'client']);

const reportSkipped = reportOnce();

const entityStates = (items: unknown[]) =>
  keepValid(items, EntityStateSchema, ({ index, problem }) => {
    reportSkipped([index, problem], () => {
      logger.warning('Home Assistant state {index} was skipped: {problem}', { index, problem });
    });
  });

const HomeInfoSchema = z.object({
  location_name: z.optional(z.string()),
  version: z.optional(z.string()),
  time_zone: z.optional(z.string()),
  language: z.optional(z.string()),
  unit_system: z.optional(z.object({ temperature: z.optional(z.string()) })),
});

export type HomeInfo = z.infer<typeof HomeInfoSchema>;

export type HomeServiceCall = { domain: string; service: string; data: Record<string, unknown> };

const ServiceDomainSchema = z.object({
  domain: z.string(),
  services: z.record(
    z.string(),
    z.object({
      description: z.optional(z.string()),
      fields: z.optional(z.record(z.string(), z.unknown())),
    }),
  ),
});

// A whole home's states run to a few megabytes; artwork and vacuum maps are well under theirs.
const JSON_BYTES = 32 * 1024 * 1024;
const ART_BYTES = 4 * 1024 * 1024;
const MAP_BYTES = 8 * 1024 * 1024;
const INFO_TTL_MS = 5 * 60_000;

const NOT_CONNECTED = 'Home Assistant is not connected. Set it up under Bot, Connectors.';

const refused = (status: number) =>
  status === 401
    ? new RequestError('unavailable', 'Home Assistant rejected the access token.')
    : undefined;

type Send = { method?: string; body?: string; signal?: AbortSignal | undefined };

const createTransport = (config: () => Promise<HomeAssistantConfig>, fetchImpl: typeof fetch) => {
  const request = async (path: string, { method, body, signal }: Send = {}) => {
    const { url, token } = await config();

    if (!url || !token) throw new Error(NOT_CONNECTED);

    return requestExternal(fetchImpl, {
      service: 'Home Assistant',
      url: `${url}${path}`,
      ...(method ? { method } : {}),
      ...(body === undefined ? {} : { body }),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      signal,
      refused,
    });
  };

  const call = async <S extends z.core.$ZodType>(path: string, schema: S, send?: Send) =>
    parseOrThrow(schema, await (await request(path, send)).json(JSON_BYTES), () =>
      unexpectedAnswer('Home Assistant'),
    );

  const picture = async (path: string, entityId: string, limit: number, signal?: AbortSignal) => {
    const answer = await request(path, { signal });

    return {
      bytes: await answer.bytes(limit, () => new Error(`The picture for ${entityId} is too big.`)),
      type: answer.type ?? 'application/octet-stream',
    };
  };

  return { call, picture };
};

const cachedHomeInfo = (
  config: () => Promise<HomeAssistantConfig>,
  read: () => Promise<HomeInfo>,
) => {
  let cachedInfo:
    { url: string; token: string; expiresAt: number; promise: Promise<HomeInfo> } | undefined;

  return async ({ fresh = false } = {}): Promise<HomeInfo> => {
    const { url, token } = await config();

    if (!url || !token) {
      cachedInfo = undefined;

      return read();
    }

    const now = Date.now();

    if (
      !fresh &&
      cachedInfo &&
      cachedInfo.url === url &&
      cachedInfo.token === token &&
      cachedInfo.expiresAt > now
    ) {
      return cachedInfo.promise;
    }

    const promise = read().catch((error: unknown) => {
      if (cachedInfo?.promise === promise) cachedInfo = undefined;

      throw error;
    });

    cachedInfo = { url, token, expiresAt: now + INFO_TTL_MS, promise };

    return promise;
  };
};

export const createHomeAssistantClient = (
  config: () => Promise<HomeAssistantConfig>,
  fetchImpl: typeof fetch = fetch,
) => {
  const { call, picture } = createTransport(config, fetchImpl);

  return {
    configured: async () => {
      const { url, token } = await config();

      return Boolean(url && token);
    },
    // The Connectors page waits on this, so a home that's down fails fast.
    info: cachedHomeInfo(config, () =>
      call('/api/config', HomeInfoSchema, { signal: AbortSignal.timeout(5000) }),
    ),
    states: async () => entityStates(await call('/api/states', z.array(z.unknown()))),
    state: (entityId: string) =>
      call(`/api/states/${encodeURIComponent(entityId)}`, EntityStateSchema),
    services: () => call('/api/services', z.array(ServiceDomainSchema)),
    calendars: () => call('/api/calendars', z.unknown()),
    events: (entityId: string, start: Date, end: Date) =>
      call(
        `/api/calendars/${encodeURIComponent(entityId)}?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`,
        z.unknown(),
      ),
    image: async (entityId: string, signal?: AbortSignal) =>
      (
        await picture(
          `/api/image_proxy/${encodeURIComponent(entityId)}`,
          entityId,
          MAP_BYTES,
          signal,
        )
      ).bytes,
    mediaArt: (entityId: string, signal?: AbortSignal) =>
      picture(
        `/api/media_player_proxy/${encodeURIComponent(entityId)}`,
        entityId,
        ART_BYTES,
        signal,
      ),
    callService: async (domain: string, service: string, data: Record<string, unknown>) =>
      entityStates(
        await call(
          `/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`,
          z.array(z.unknown()),
          { method: 'POST', body: JSON.stringify(data) },
        ),
      ),
  };
};

export type HomeAssistantClient = ReturnType<typeof createHomeAssistantClient>;
