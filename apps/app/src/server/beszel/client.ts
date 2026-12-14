import { getLogger } from '@logtape/logtape';
import { BESZEL_CONTAINER_ID, BESZEL_ID } from '@visor/shared/integrations/beszel';
import { RequestError } from '@visor/shared/responses';
import { keepValid, reportOnce } from '@visor/shared/wire';
import * as z from 'zod';

import { requestExternal, unexpectedAnswer } from '~/server/connectors/external-request';
import { jwtClaims } from '~/server/connectors/jwt-claims';

import type { BeszelConfig } from './config';

const NOT_CONNECTED = 'Beszel is not connected. Set it up under Bot, Connectors.';

const REFUSED =
  'Beszel didn’t take the API token. Make a new one and save it under Bot, Connectors.';

const CHECK_BYTES = 64 * 1024;
// A page of stats records carries each one's full reading: temperatures, disks, interfaces.
const PAGE_BYTES = 8 * 1024 * 1024;
const CONTAINER_LOGS_BYTES = 2 * 1024 * 1024;
const CONTAINER_INFO_BYTES = 512 * 1024;
const PER_PAGE = 500;
const MAX_PAGES = 4;

const number = z.number().catch(0);
const optionalNumber = z.number().optional().catch(undefined);
const pair = z.tuple([z.number(), z.number()]).optional().catch(undefined);

// A PocketBase token's claims: the user it acts as and, in seconds, when it stops working.
const ClaimsSchema = z.object({ id: z.string().regex(BESZEL_ID), exp: z.number().optional() });

const tokenClaims = (token: string) => jwtClaims(token, ClaimsSchema);

export const tokenExpiry = (token: string) => {
  const exp = tokenClaims(token)?.exp;

  return exp === undefined ? undefined : new Date(exp * 1000).toISOString();
};

const PageSchema = z.object({ items: z.array(z.unknown()), totalPages: z.number().optional() });

/** A `systems` record. `info` is Beszel's `system.Info`, keyed as the agent sends it. */
const SystemRecordSchema = z.object({
  id: z.string().regex(BESZEL_ID),
  name: z.string(),
  status: z.enum(['up', 'down', 'paused', 'pending']).catch('pending'),
  updated: z.string(),
  info: z
    .object({
      u: optionalNumber,
      cpu: number,
      mp: number,
      dp: number,
      la: z.tuple([z.number(), z.number(), z.number()]).optional().catch(undefined),
      c: optionalNumber,
      t: optionalNumber,
      v: z.string().optional().catch(undefined),
      dt: optionalNumber,
      bb: optionalNumber,
      efs: z.record(z.string(), z.number()).optional().catch(undefined),
      sv: pair,
      pu: z.array(z.number()).optional().catch(undefined),
      k: z.string().optional().catch(undefined),
      h: z.string().optional().catch(undefined),
      p: z.boolean().optional().catch(undefined),
    })
    .nullish()
    .catch(undefined),
});

export type SystemRecord = z.infer<typeof SystemRecordSchema>;

const DetailsRecordSchema = z.object({
  id: z.string(),
  hostname: z.string().optional().catch(undefined),
  kernel: z.string().optional().catch(undefined),
  arch: z.string().optional().catch(undefined),
  podman: z.boolean().optional().catch(undefined),
  cores: optionalNumber,
  threads: optionalNumber,
  cpu: z.string().optional().catch(undefined),
  os_name: z.string().optional().catch(undefined),
  memory: optionalNumber,
});

export type DetailsRecord = z.infer<typeof DetailsRecordSchema>;

const ExtraFsStatsSchema = z.object({
  d: optionalNumber,
  du: optionalNumber,
  rb: optionalNumber,
  wb: optionalNumber,
  r: optionalNumber,
  w: optionalNumber,
});

const GpuStatsSchema = z.object({
  n: z.string().catch('GPU'),
  u: number,
  mu: optionalNumber,
  mt: optionalNumber,
  p: optionalNumber,
  pp: optionalNumber,
});

/**
 * A `system_stats` record's reading, Beszel's `system.Stats`. Memory and disk come in GB (GiB),
 * with exact bytes in `mem` and `swap` from newer agents; `b` and `dio` are bytes a second, sent
 * first; `ns`, `nr`, `dr` and `dw` are MB a second from agents before 0.13.
 */
const StatsSchema = z.object({
  cpu: number,
  m: number,
  mu: number,
  mp: number,
  mem: z.array(z.number()).optional().catch(undefined),
  s: optionalNumber,
  su: optionalNumber,
  swap: pair,
  d: number,
  du: number,
  dp: number,
  b: pair,
  ns: optionalNumber,
  nr: optionalNumber,
  dio: pair,
  dr: optionalNumber,
  dw: optionalNumber,
  t: z.record(z.string(), z.number()).optional().catch(undefined),
  efs: z.record(z.string(), ExtraFsStatsSchema.nullish()).optional().catch(undefined),
  g: z.record(z.string(), GpuStatsSchema).optional().catch(undefined),
  la: z.tuple([z.number(), z.number(), z.number()]).optional().catch(undefined),
});

export type Stats = z.infer<typeof StatsSchema>;

const StatsRecordSchema = z.object({
  system: z.string(),
  created: z.string(),
  stats: StatsSchema,
});

export type StatsRecord = z.infer<typeof StatsRecordSchema>;

/** A container in a `container_stats` record: CPU percent, memory in MB, `b` bytes a second. */
const ContainerSchema = z.object({
  n: z.string(),
  c: number,
  m: number,
  b: pair,
  ns: optionalNumber,
  nr: optionalNumber,
});

export type ContainerReading = z.infer<typeof ContainerSchema>;

const ContainerRecordSchema = z.object({
  system: z.string(),
  created: z.string(),
  stats: z.array(z.unknown()).catch([]),
});

export type ContainerRecord = { system: string; created: string; stats: ContainerReading[] };

const ContainerEntrySchema = z.object({
  id: z.string(),
  system: z.string(),
  name: z.string(),
  image: z.string().catch(''),
  ports: z.string().catch(''),
  status: z.string().catch(''),
  health: z.number().catch(0),
  cpu: number,
  memory: number,
  net: number,
  updatable: z.boolean().optional().catch(undefined),
  updated: z.number().catch(0),
});

export type ContainerEntry = z.infer<typeof ContainerEntrySchema>;

const ContainerLogsResponseSchema = z.object({ logs: z.string().catch('') });

const ContainerInfoResponseSchema = z.object({ info: z.string().catch('') });

/** Beszel's record types: one a minute, then each averaged over this many minutes. */
export type RecordType = '1m' | '10m' | '20m' | '120m' | '480m';

/** PocketBase's own date format, which its filters compare as text. */
const pocketTime = (at: number) => new Date(at).toISOString().replace('T', ' ');

export const pocketInstant = (value: string) => Date.parse(value.replace(' ', 'T'));

const refused = (status: number) => {
  if (status === 401 || status === 403) return new RequestError('unavailable', REFUSED);

  if (status === 404) {
    return new RequestError('unavailable', "Beszel's API isn't at that address. Check it.");
  }

  return undefined;
};

const unexpected = () => unexpectedAnswer('Beszel');

const logger = getLogger(['visor', 'beszel', 'client']);

const reportSkipped = reportOnce();

const keepFitting = <S extends z.ZodType>(
  items: unknown[],
  schema: S,
  what: string,
  identity: (index: number) => unknown,
) =>
  keepValid(items, schema, ({ index, problem }) => {
    reportSkipped([what, identity(index), problem], () => {
      logger.warning('Beszel {what} {index} was skipped: {problem}', { what, index, problem });
    });
  });

const each = <S extends z.ZodType>(items: unknown[], schema: S, what: string) =>
  keepFitting(items, schema, what, (index) => index);

// oxlint-disable-next-line visor/comments
// Readings are new records on every poll, so one problem across them is reported once.
const eachReading = <S extends z.ZodType>(items: unknown[], schema: S, what: string) =>
  keepFitting(items, schema, what, () => 'any');

const send = async (
  fetchImpl: typeof fetch,
  {
    url,
    token,
    limit,
    signal,
    refusal = refused,
  }: {
    url: string;
    token: string;
    limit: number;
    signal?: AbortSignal | undefined;
    refusal?: (status: number) => Error | undefined;
  },
) => {
  const answer = await requestExternal(fetchImpl, {
    service: 'Beszel',
    url,
    headers: { accept: 'application/json', authorization: token },
    signal,
    refused: refusal,
  });

  return answer.json(limit);
};

/**
 * Beszel's PocketBase API as the token's user, each call bounded in size and time and never
 * redirected, since a redirect would carry the token.
 */
const createBeszelTransport = (config: () => Promise<BeszelConfig>, fetchImpl: typeof fetch) => {
  const configured = async () => {
    const { url, token } = await config();

    if (!url || !token) throw new RequestError('unavailable', NOT_CONNECTED);

    // PocketBase reads a lapsed token as a guest's, whose lists are empty, so it's never sent.
    const expiry = tokenExpiry(token);

    if (expiry && Date.parse(expiry) <= Date.now()) {
      throw new RequestError(
        'unavailable',
        `Beszel’s API token expired on ${expiry.slice(0, 10)}. Make a new one and save it under Bot, Connectors.`,
      );
    }

    return { url, token };
  };

  const get = async (
    path: string,
    signal?: AbortSignal,
    options?: { limit?: number; refusal?: (status: number) => Error | undefined },
  ) => {
    const { url, token } = await configured();

    return send(fetchImpl, {
      url: `${url}${path}`,
      token,
      limit: options?.limit ?? PAGE_BYTES,
      signal,
      ...(options?.refusal ? { refusal: options.refusal } : {}),
    });
  };

  /**
   * Whether Beszel still takes the token, by reading its own user, which a guest can't see. A token
   * revoked by a new password reads as a guest's, so an empty list is checked this way.
   */
  const check = async (signal?: AbortSignal) => {
    const { url, token } = await configured();
    const user = tokenClaims(token)?.id;

    if (!user) throw new RequestError('unavailable', REFUSED);

    await send(fetchImpl, {
      url: `${url}/api/collections/users/records/${user}?fields=id`,
      token,
      limit: CHECK_BYTES,
      signal,
      refusal: () => new RequestError('unavailable', REFUSED),
    });
  };

  return { get, check };
};

type ListOptions = { filter?: string; sort?: string; fields?: string };

type Transport = ReturnType<typeof createBeszelTransport>;

type ListFn = (
  collection: string,
  options: ListOptions,
  signal?: AbortSignal,
) => Promise<unknown[]>;

const containerEndpointRefusal = (status: number) => {
  if (status === 401) return new RequestError('unavailable', REFUSED);

  if (status === 403 || status === 404) {
    return new RequestError('not-found', 'Container details are unavailable on this Beszel hub.');
  }

  return undefined;
};

const createContainerClient = (transport: Transport, list: ListFn) => {
  const containerStats = async (filter: string, sort: string, signal?: AbortSignal) =>
    eachReading(
      await list('container_stats', { filter, sort, fields: 'system,created,stats' }, signal),
      ContainerRecordSchema,
      'container record',
    ).map((record) => ({
      ...record,
      stats: eachReading(record.stats, ContainerSchema, 'container'),
    }));

  const containerEndpoint = async (
    endpoint: 'logs' | 'info',
    system: string,
    containerId: string,
    limit: number,
    signal?: AbortSignal,
  ) => {
    if (!BESZEL_ID.test(system)) {
      throw new RequestError('not-found', 'Beszel has no such system.');
    }

    if (!BESZEL_CONTAINER_ID.test(containerId)) {
      throw new RequestError('not-found', 'Beszel has no such container.');
    }

    const query = new URLSearchParams({ system, container: containerId });

    return transport.get(`/api/beszel/containers/${endpoint}?${query}`, signal, {
      limit,
      refusal: containerEndpointRefusal,
    });
  };

  return {
    containers: (since: number, signal?: AbortSignal): Promise<ContainerRecord[]> =>
      containerStats(`type='1m' && created>='${pocketTime(since)}'`, '-created', signal),
    systemContainerStats: (
      system: string,
      type: RecordType,
      since: number,
      signal?: AbortSignal,
    ): Promise<ContainerRecord[]> => {
      if (!BESZEL_ID.test(system)) {
        throw new RequestError('not-found', 'Beszel has no such system.');
      }

      return containerStats(
        `system='${system}' && type='${type}' && created>='${pocketTime(since)}'`,
        'created',
        signal,
      );
    },
    containerEntries: async (signal?: AbortSignal): Promise<ContainerEntry[]> =>
      each(
        await list(
          'containers',
          {
            fields: 'id,system,name,image,ports,status,health,cpu,memory,net,updatable,updated',
          },
          signal,
        ),
        ContainerEntrySchema,
        'container entry',
      ),
    containerLogs: async (system: string, containerId: string, signal?: AbortSignal) => {
      const parsed = ContainerLogsResponseSchema.safeParse(
        await containerEndpoint('logs', system, containerId, CONTAINER_LOGS_BYTES, signal),
      );

      if (!parsed.success) throw unexpected();

      return parsed.data.logs;
    },
    containerInfo: async (system: string, containerId: string, signal?: AbortSignal) => {
      const parsed = ContainerInfoResponseSchema.safeParse(
        await containerEndpoint('info', system, containerId, CONTAINER_INFO_BYTES, signal),
      );

      if (!parsed.success) throw unexpected();

      return parsed.data.info;
    },
  };
};

export const createBeszelClient = (
  config: () => Promise<BeszelConfig>,
  fetchImpl: typeof fetch = fetch,
) => {
  const transport = createBeszelTransport(config, fetchImpl);

  const list: ListFn = async (collection, options, signal) => {
    const items: unknown[] = [];

    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = new URLSearchParams({
        page: String(page),
        perPage: String(PER_PAGE),
        skipTotal: '1',
        ...options,
      });

      const parsed = PageSchema.safeParse(
        await transport.get(`/api/collections/${collection}/records?${query}`, signal),
      );

      if (!parsed.success) throw unexpected();

      items.push(...parsed.data.items);

      if (parsed.data.items.length < PER_PAGE) break;
    }

    return items;
  };

  const stats = async (filter: string, signal?: AbortSignal) =>
    eachReading(
      await list(
        'system_stats',
        { filter, sort: 'created', fields: 'system,created,stats' },
        signal,
      ),
      StatsRecordSchema,
      'stats record',
    );

  return {
    configured: async () => {
      const { url, token } = await config();

      return Boolean(url && token);
    },
    /** Every system the token's user sees; none at all is checked, since a guest sees none. */
    systems: async (signal?: AbortSignal) => {
      const systems = each(
        await list('systems', { sort: 'name' }, signal),
        SystemRecordSchema,
        'system',
      );

      if (!systems.length) await transport.check(signal);

      return systems;
    },
    details: async (signal?: AbortSignal) =>
      each(await list('system_details', {}, signal), DetailsRecordSchema, 'system details'),
    stats: (type: RecordType, since: number, signal?: AbortSignal) =>
      stats(`type='${type}' && created>='${pocketTime(since)}'`, signal),
    systemStats: (system: string, type: RecordType, since: number, signal?: AbortSignal) => {
      if (!BESZEL_ID.test(system)) {
        throw new RequestError('not-found', 'Beszel has no such system.');
      }

      return stats(
        `system='${system}' && type='${type}' && created>='${pocketTime(since)}'`,
        signal,
      );
    },
    ...createContainerClient(transport, list),
  };
};
