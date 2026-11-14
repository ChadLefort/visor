import { RequestError } from '@visor/shared/responses';
import * as z from 'zod';

import { requestExternal, unexpectedAnswer } from '@/server/connectors/external-request';

import type { BeszelConfig } from './config';

const NOT_CONNECTED = 'Beszel is not connected. Set it up under Bot, Connectors.';

const REFUSED =
  'Beszel didn’t take the API token. Make a new one and save it under Bot, Connectors.';

const CHECK_BYTES = 64 * 1024;
// A page of stats records carries each one's full reading: temperatures, disks, interfaces.
const PAGE_BYTES = 8 * 1024 * 1024;
const PER_PAGE = 500;
const MAX_PAGES = 4;

/** PocketBase's record ids; anything else never reaches a filter. */
export const BESZEL_ID = /^[a-z0-9]{1,32}$/;

const number = z.number().catch(0);
const optionalNumber = z.number().optional().catch(undefined);
const pair = z.tuple([z.number(), z.number()]).optional().catch(undefined);

// A PocketBase token's claims: the user it acts as and, in seconds, when it stops working.
const ClaimsSchema = z.object({ id: z.string().regex(BESZEL_ID), exp: z.number().optional() });

/** The user a token acts as and when it expires, read from it without checking it. */
export const tokenClaims = (token: string) => {
  try {
    const payload = token.split('.')[1] ?? '';
    const parsed = ClaimsSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString()));

    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

/** When a token stops working, as an ISO time; none for one that doesn't say. */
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
    })
    .nullish()
    .catch(undefined),
});

export type SystemRecord = z.infer<typeof SystemRecordSchema>;

/** A `system_details` record, which Beszel keys by its system's id. */
const DetailsRecordSchema = z.object({
  id: z.string(),
  cores: optionalNumber,
  threads: optionalNumber,
  cpu: z.string().optional().catch(undefined),
  os_name: z.string().optional().catch(undefined),
  memory: optionalNumber,
});

export type DetailsRecord = z.infer<typeof DetailsRecordSchema>;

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

/** Beszel's record types: one a minute, then each averaged over this many minutes. */
export type RecordType = '1m' | '10m' | '20m' | '120m' | '480m';

/** PocketBase's own date format, which its filters compare as text. */
export const pocketTime = (at: number) => new Date(at).toISOString().replace('T', ' ');

/** A PocketBase date as epoch milliseconds. */
export const pocketInstant = (value: string) => Date.parse(value.replace(' ', 'T'));

const refused = (status: number) => {
  if (status === 401 || status === 403) return new RequestError('unavailable', REFUSED);

  if (status === 404)
    return new RequestError('unavailable', "Beszel's API isn't at that address. Check it.");

  return undefined;
};

const unexpected = () => unexpectedAnswer('Beszel');

/** Keeps the items that match, so one odd record never hides the rest. */
const each = <S extends z.ZodType>(items: unknown[], schema: S): z.output<S>[] =>
  items.flatMap((item) => {
    const parsed = schema.safeParse(item);

    return parsed.success ? [parsed.data] : [];
  });

/** One GET as the token's user, bounded in size and time and never redirected. */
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

    if (expiry && Date.parse(expiry) <= Date.now())
      throw new RequestError(
        'unavailable',
        `Beszel’s API token expired on ${expiry.slice(0, 10)}. Make a new one and save it under Bot, Connectors.`,
      );

    return { url, token };
  };

  /** One GET as the token's user. */
  const get = async (path: string, signal?: AbortSignal) => {
    const { url, token } = await configured();

    return send(fetchImpl, { url: `${url}${path}`, token, limit: PAGE_BYTES, signal });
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

/** Beszel's API, read with the saved user, never reading or waiting longer than each call allows. */
export const createBeszelClient = (
  config: () => Promise<BeszelConfig>,
  fetchImpl: typeof fetch = fetch,
) => {
  const transport = createBeszelTransport(config, fetchImpl);

  // A collection's records a page at a time, as many pages as a range needs.
  const list = async (collection: string, options: ListOptions, signal?: AbortSignal) => {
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
    each(
      await list(
        'system_stats',
        { filter, sort: 'created', fields: 'system,created,stats' },
        signal,
      ),
      StatsRecordSchema,
    );

  return {
    configured: async () => {
      const { url, token } = await config();

      return Boolean(url && token);
    },
    /** Every system the token's user sees; none at all is checked, since a guest sees none. */
    systems: async (signal?: AbortSignal) => {
      const systems = each(await list('systems', { sort: 'name' }, signal), SystemRecordSchema);

      if (!systems.length) await transport.check(signal);

      return systems;
    },
    details: async (signal?: AbortSignal) =>
      each(await list('system_details', {}, signal), DetailsRecordSchema),
    /** Every system's records of a type since `since`, oldest first. */
    stats: (type: RecordType, since: number, signal?: AbortSignal) =>
      stats(`type='${type}' && created>='${pocketTime(since)}'`, signal),
    /** One system's records of a type since `since`, oldest first. */
    systemStats: (system: string, type: RecordType, since: number, signal?: AbortSignal) => {
      if (!BESZEL_ID.test(system))
        throw new RequestError('not-found', 'Beszel has no such system.');

      return stats(
        `system='${system}' && type='${type}' && created>='${pocketTime(since)}'`,
        signal,
      );
    },
    /** Each system's latest containers, newest record first, since `since`. */
    containers: async (since: number, signal?: AbortSignal): Promise<ContainerRecord[]> =>
      each(
        await list(
          'container_stats',
          {
            filter: `type='1m' && created>='${pocketTime(since)}'`,
            sort: '-created',
            fields: 'system,created,stats',
          },
          signal,
        ),
        ContainerRecordSchema,
      ).map((record) => ({ ...record, stats: each(record.stats, ContainerSchema) })),
  };
};

export type BeszelClient = ReturnType<typeof createBeszelClient>;
