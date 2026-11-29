import { getLogger } from '@logtape/logtape';
import { BoundedBodyError, readBounded, readBoundedJson } from '@visor/shared/bounded-body';
import { keepValid, parseOrThrow, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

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
const ERROR_BYTES = 64 * 1024;
const ART_BYTES = 4 * 1024 * 1024;
const MAP_BYTES = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 20_000;
const INFO_TTL_MS = 5 * 60_000;

const NOT_CONNECTED = 'Home Assistant is not connected. Set it up under Bot, Connectors.';

const createTransport = (config: () => Promise<HomeAssistantConfig>, fetchImpl: typeof fetch) => {
  const call = async <S extends z.core.$ZodType>(
    path: string,
    schema: S,
    init: RequestInit = {},
    timeout = DEFAULT_TIMEOUT_MS,
  ) => {
    const { url, token } = await config();

    if (!url || !token) throw new Error(NOT_CONNECTED);

    const response = await fetchImpl(`${url}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeout),
    });

    if (response.status === 401) throw new Error('Home Assistant rejected the access token.');

    if (!response.ok) {
      const detail = await readBounded(response.body, { limit: ERROR_BYTES }).then(
        (bytes) => new TextDecoder().decode(bytes).slice(0, 200),
        () => '',
      );

      throw new Error(`Home Assistant answered ${response.status}: ${detail}`);
    }

    const answer = await readBoundedJson(response.body, { limit: JSON_BYTES }).catch(
      (error: unknown) => {
        throw new Error(
          error instanceof BoundedBodyError && error.reason === 'too-large'
            ? `Home Assistant's answer to ${path} is too big.`
            : `Home Assistant's answer to ${path} isn't JSON.`,
        );
      },
    );

    return parseOrThrow(
      schema,
      answer,
      () => new Error(`Home Assistant's answer to ${path} isn't what Visor expects.`),
    );
  };

  const picture = async (path: string, entityId: string, limit: number, signal?: AbortSignal) => {
    const { url, token } = await config();

    if (!url || !token) throw new Error(NOT_CONNECTED);

    const both = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(DEFAULT_TIMEOUT_MS)])
      : AbortSignal.timeout(DEFAULT_TIMEOUT_MS);

    const response = await fetchImpl(`${url}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: both,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});

      throw new Error(`Home Assistant answered ${response.status} for ${entityId}.`);
    }

    const bytes = await readBounded(response.body, { limit, signal: both }).catch(
      (error: unknown) => {
        throw error instanceof BoundedBodyError && error.reason === 'too-large'
          ? new Error(`The picture for ${entityId} is too big.`)
          : error;
      },
    );

    return {
      bytes,
      type: response.headers.get('content-type') ?? 'application/octet-stream',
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
    info: cachedHomeInfo(config, () => call('/api/config', HomeInfoSchema, {}, 5000)),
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
