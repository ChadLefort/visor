import { BoundedBodyError, readBounded, readBoundedJson } from '@visor/shared/bounded-body';

import type { HomeAssistantConfig } from './config';

export type EntityState = {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
};

/** The parts of Home Assistant's config Visor reads. */
export type HomeInfo = {
  location_name?: string;
  version?: string;
  time_zone?: string;
  language?: string;
  unit_system?: { temperature?: string };
};

/** A Home Assistant service call: its service name and the data beside `entity_id`. */
export type HomeServiceCall = { domain: string; service: string; data: Record<string, unknown> };

type ServiceDomain = {
  domain: string;
  services: Record<string, { description?: string; fields?: Record<string, unknown> }>;
};

// A whole home's states run to a few megabytes; artwork and vacuum maps are well under theirs.
const JSON_BYTES = 32 * 1024 * 1024;
const ERROR_BYTES = 64 * 1024;
const ART_BYTES = 4 * 1024 * 1024;
const MAP_BYTES = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 20_000;
const INFO_TTL_MS = 5 * 60_000;

const NOT_CONNECTED = 'Home Assistant is not connected. Set it up under Bot, Connectors.';

const createTransport = (config: () => Promise<HomeAssistantConfig>, fetchImpl: typeof fetch) => {
  const call = async <T>(
    path: string,
    init: RequestInit = {},
    timeout = DEFAULT_TIMEOUT_MS,
  ): Promise<T> => {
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

    return (await readBoundedJson(response.body, { limit: JSON_BYTES }).catch((error: unknown) => {
      throw new Error(
        error instanceof BoundedBodyError && error.reason === 'too-large'
          ? `Home Assistant's answer to ${path} is too big.`
          : `Home Assistant's answer to ${path} isn't JSON.`,
      );
    })) as T;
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
      await response.body?.cancel().catch(() => {
        // The body may already be closed.
      });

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
    )
      return cachedInfo.promise;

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
    info: cachedHomeInfo(config, () => call<HomeInfo>('/api/config', {}, 5000)),
    states: () => call<EntityState[]>('/api/states'),
    state: (entityId: string) => call<EntityState>(`/api/states/${encodeURIComponent(entityId)}`),
    services: () => call<ServiceDomain[]>('/api/services'),
    /** Every calendar entity, unchecked; the calendar sources read checks it. */
    calendars: () => call<unknown>('/api/calendars'),
    /** A calendar's events between two times, unchecked, as Home Assistant's calendar API lists them. */
    events: (entityId: string, start: Date, end: Date) =>
      call<unknown>(
        `/api/calendars/${encodeURIComponent(entityId)}?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`,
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
    callService: (domain: string, service: string, data: Record<string, unknown>) =>
      call<EntityState[]>(
        `/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`,
        { method: 'POST', body: JSON.stringify(data) },
      ),
  };
};

export type HomeAssistantClient = ReturnType<typeof createHomeAssistantClient>;
