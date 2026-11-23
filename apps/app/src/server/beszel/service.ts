import { getLogger } from '@logtape/logtape';
import {
  FRAME_SYSTEMS_MAX,
  type FrameServers,
  NO_FRAME_SERVERS,
} from '@visor/shared/frame-servers';
import {
  BESZEL_POLL_MS,
  type BeszelSettingsView,
  type BeszelStatus,
  type BeszelUpdate,
  type ServerAlert,
  serverAlerts,
  type ServerDetail,
  type ServerRange,
  type ServersOverview,
} from '@visor/shared/integrations/beszel';
import {
  BUSY_CONTAINERS,
  type BusyContainer,
  type ServerContainer,
  type ServerSeries,
  type ServerSystem,
} from '@visor/shared/integrations/beszel-system';
import { RequestError } from '@visor/shared/responses';

import { createPromiseCache } from '@/server/cache/promises';
import type { SecretRow } from '@/server/database/secret-rows';

import {
  type ContainerRecord,
  createBeszelClient,
  pocketInstant,
  type StatsRecord,
  tokenExpiry,
} from './client';
import { applyBeszelUpdate, createBeszelConfigStore } from './config';
import { bySystem, containersOf, RANGE_RECORDS, seriesOf, systemOf } from './readings';

const logger = getLogger(['visor', 'beszel']);

const MINUTE = 60_000;
// Room for the record that lands as the hour turns over.
const HOUR_READ_MS = 61 * MINUTE;
// Beszel writes containers each minute; a system that's gone quiet keeps its last ones a while.
const CONTAINER_READ_MS = 5 * MINUTE;

const EMPTY_SERIES: ServerSeries = {
  at: [],
  cpu: [],
  memory: [],
  recv: [],
  sent: [],
  read: [],
  write: [],
};

export type BeszelOptions = {
  row: SecretRow;
  fetch?: typeof fetch;
  now?: () => number;
  /** How often Beszel is read; tests pass their own. */
  intervalMs?: number;
};

/** What the last read of Beszel found. */
type Snapshot = {
  url: string;
  readAt: number;
  systems: ServerSystem[];
  /** The last hour's 1-minute records, kept so the next read asks only for newer ones. */
  records: StatsRecord[];
  hour: Map<string, ServerSeries>;
  containers: Map<string, ServerContainer[]>;
};

const message = (error: unknown) =>
  error instanceof RequestError ? error.message : 'Beszel did not answer.';

const latestContainers = (records: readonly ContainerRecord[]) => {
  const latest = new Map<string, ServerContainer[]>();

  // Newest first, so each system's first record is the one that counts.
  for (const record of records)
    if (!latest.has(record.system)) latest.set(record.system, containersOf(record.stats));

  return latest;
};

// A minute back from the newest record kept, for one that landed late, or the whole hour.
const hourSince = (kept: readonly StatsRecord[], now: number) => {
  const newest = kept.at(-1);

  return Math.max(now - HOUR_READ_MS, newest ? pocketInstant(newest.created) - MINUTE : 0);
};

// The hour's records with the newer ones read since, each once, oldest first, none past the hour.
const mergeHour = (kept: readonly StatsRecord[], fresh: readonly StatsRecord[], now: number) => {
  const byKey = new Map(
    [...kept, ...fresh].map((record) => [`${record.system}\n${record.created}`, record]),
  );

  return [...byKey.values()]
    .filter((record) => pocketInstant(record.created) >= now - HOUR_READ_MS)
    .sort((a, b) => a.created.localeCompare(b.created));
};

const readSnapshot = async (
  client: ReturnType<typeof createBeszelClient>,
  url: string,
  now: number,
  previous: Snapshot | undefined,
): Promise<Snapshot> => {
  const kept = previous?.url === url ? previous.records : [];

  const [systems, details, fresh, containers] = await Promise.all([
    client.systems(),
    // Details only add hardware names; a hub that hides them still shows the rest.
    client.details().catch(() => []),
    client.stats('1m', hourSince(kept, now)),
    client.containers(now - CONTAINER_READ_MS),
  ]);

  const records = mergeHour(kept, fresh, now);
  const stats = bySystem(records);
  const latest = latestContainers(containers);
  const detailsById = new Map(details.map((record) => [record.id, record]));

  return {
    url,
    readAt: now,
    systems: systems.map((record) =>
      systemOf(
        record,
        detailsById.get(record.id),
        stats.get(record.id)?.at(-1)?.stats,
        latest.get(record.id)?.length,
      ),
    ),
    records,
    hour: new Map([...stats].map(([id, list]) => [id, seriesOf(list)])),
    containers: latest,
  };
};

// When each alert was first seen, kept while it lasts, so a dismissal holds until it clears.
const createAlertClock = (now: () => number) => {
  const seen = new Map<string, string>();

  return {
    alerts: (systems: readonly ServerSystem[]) => {
      const current = new Set<string>();

      const alerts = serverAlerts(systems, (key) => {
        current.add(key);

        if (!seen.has(key)) seen.set(key, new Date(now()).toISOString());

        return seen.get(key) ?? '';
      });

      for (const key of seen.keys()) if (!current.has(key)) seen.delete(key);

      return alerts;
    },
    clear: () => seen.clear(),
  };
};

const busiest = (snapshot: Snapshot): BusyContainer[] =>
  snapshot.systems
    .flatMap((system) =>
      (snapshot.containers.get(system.id) ?? []).map((container) => ({
        ...container,
        system: system.name,
      })),
    )
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, BUSY_CONTAINERS);

type Client = ReturnType<typeof createBeszelClient>;

type PollerParts = {
  config: ReturnType<typeof createBeszelConfigStore>;
  client: Client;
  now: () => number;
  intervalMs: number;
};

/** Beszel read every minute and on demand: the last good reading, what's wrong now, and who hears. */
const createPoller = ({ config, client, now, intervalMs }: PollerParts) => {
  const clock = createAlertClock(now);
  const listeners = new Set<() => void>();
  let snapshot: Snapshot | undefined;
  let alerts: ServerAlert[] = [];
  let error: string | undefined;
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const poll = async () => {
    const saved = await config.read().catch(() => ({ url: undefined }));

    if (!saved.url || !(await client.configured())) {
      snapshot = undefined;
      error = undefined;
    } else {
      try {
        snapshot = await readSnapshot(client, saved.url, now(), snapshot);
        error = undefined;
      } catch (failure) {
        // The last reading stays for the page and the frame; the status says why it's old.
        error = message(failure);
        logger.warning('Beszel could not be read: {error}', { error });
      }
    }

    alerts = snapshot ? clock.alerts(snapshot.systems) : [];

    for (const listener of listeners) listener();
  };

  /** Reads Beszel now, sharing a read already going. */
  const refresh = () => {
    running ??= poll().finally(() => {
      running = undefined;
    });

    return running;
  };

  /** Forgets what the last hub or user reported. */
  const reset = () => {
    snapshot = undefined;
    clock.clear();
  };

  return {
    refresh,
    start: () => {
      timer ??= setInterval(() => void refresh(), intervalMs);
      void refresh();
    },
    snapshot: () => snapshot,
    error: () => error,
    alerts: () => alerts,
    /** The first read after startup or a save, so a page opened then doesn't show nothing. */
    current: async () => {
      if (!snapshot && (await client.configured())) await refresh();

      return snapshot;
    },
    /**
     * Reads Beszel afresh after a save: a read already going used the old settings, so it ends
     * first, and what it found is forgotten before the next.
     */
    restart: async () => {
      await running;
      reset();
      await refresh();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    close: () => {
      clearInterval(timer);
      timer = undefined;
      listeners.clear();
    },
  };
};

type Poller = ReturnType<typeof createPoller>;

const sparkOf = (series: ServerSeries) =>
  series.at.map((at, index): [number, number] => [at, series.cpu[index] ?? 0]);

/** Ranges past the hour, read from Beszel's longer records and shared for a minute. */
const createRangeReads = (client: Client, now: () => number) => {
  const cache = createPromiseCache<string, StatsRecord[]>({ ttlMs: MINUTE, maxEntries: 16, now });

  return {
    /** Each system's CPU over the range, as `[epochMs, percent]`. */
    spark: async (range: ServerRange, found: Snapshot) => {
      if (range === '1h') return (id: string) => sparkOf(found.hour.get(id) ?? EMPTY_SERIES);

      const { type, span } = RANGE_RECORDS[range];
      const grouped = bySystem(await cache.read(range, () => client.stats(type, now() - span)));

      return (id: string) => sparkOf(seriesOf(grouped.get(id) ?? []));
    },
    series: async (id: string, range: ServerRange, found: Snapshot) => {
      if (range === '1h') return found.hour.get(id) ?? EMPTY_SERIES;

      const { type, span } = RANGE_RECORDS[range];

      return seriesOf(
        await cache.read(`${id}:${range}`, () => client.systemStats(id, type, now() - span)),
      );
    },
    clear: cache.clear,
  };
};

const frameServers = (poller: Poller): FrameServers => {
  const snapshot = poller.snapshot();

  if (!snapshot) return NO_FRAME_SERVERS;

  return {
    connected: !poller.error(),
    systems: snapshot.systems.slice(0, FRAME_SYSTEMS_MAX).map((system) => ({
      ...system,
      history: snapshot.hour.get(system.id) ?? EMPTY_SERIES,
    })),
    containers: busiest(snapshot),
  };
};

const statusOf = (poller: Poller): BeszelStatus => {
  const snapshot = poller.snapshot();
  const error = poller.error();

  if (error || !snapshot) return { connected: false, error: error ?? 'Beszel did not answer.' };

  return { connected: true, systems: snapshot.systems.length };
};

const settingsView = async (
  config: ReturnType<typeof createBeszelConfigStore>,
  client: Client,
  poller: Poller,
): Promise<BeszelSettingsView> => {
  const { url, token } = await config.read();
  const status = (await client.configured()) ? statusOf(poller) : undefined;
  const expiresAt = token && tokenExpiry(token);

  return {
    ...(url ? { url } : {}),
    tokenSet: Boolean(token),
    ...(expiresAt ? { expiresAt } : {}),
    ...(status ? { status } : {}),
  };
};

/**
 * The Beszel connector: its settings, and its systems read every minute for the Servers page, the
 * frame and Needs you. The token stays on the server; pages get numbers only.
 */
// Every system Beszel last read, each with its CPU over the range, and the busiest containers.
const serversOverview = async (
  poller: Poller,
  ranges: ReturnType<typeof createRangeReads>,
  range: ServerRange,
): Promise<ServersOverview> => {
  const found = await poller.current();
  const error = poller.error();

  if (!found) return { connected: false, ...(error ? { error } : {}), range, systems: [] };

  const cpu = await ranges.spark(range, found);

  return {
    connected: !error,
    url: found.url,
    readAt: new Date(found.readAt).toISOString(),
    ...(error ? { error } : {}),
    range,
    systems: found.systems.map((system) => ({ ...system, spark: cpu(system.id) })),
    containers: busiest(found),
  };
};

export const openBeszel = ({
  row,
  fetch,
  now = Date.now,
  intervalMs = BESZEL_POLL_MS,
}: BeszelOptions) => {
  const config = createBeszelConfigStore(row);
  const client = createBeszelClient(config.read, fetch);
  const poller = createPoller({ config, client, now, intervalMs });
  const ranges = createRangeReads(client, now);

  return {
    /** Starts reading Beszel every minute. */
    start: poller.start,
    refresh: poller.refresh,
    /** Tries Beszel again each time, since it may have come and gone. */
    settings: async () => {
      await poller.refresh();

      return settingsView(config, client, poller);
    },
    save: async (input: BeszelUpdate) => {
      await config.write(applyBeszelUpdate(await config.read(), input));
      ranges.clear();
      await poller.restart();

      return settingsView(config, client, poller);
    },
    overview: (range: ServerRange) => serversOverview(poller, ranges, range),
    detail: async (id: string, range: ServerRange): Promise<ServerDetail> => {
      const found = await poller.current();
      const system = found?.systems.find((item) => item.id === id);

      if (!found || !system) throw new RequestError('not-found', 'Beszel has no such system.');

      return {
        url: found.url,
        readAt: new Date(found.readAt).toISOString(),
        range,
        system,
        series: await ranges.series(id, range, found),
        containers: found.containers.get(id) ?? [],
      };
    },
    /** What's down or full now, for Needs you. */
    alerts: poller.alerts,
    /** The frame's server cards, sent again after every read that changes them. */
    frame: { snapshot: () => frameServers(poller), subscribe: poller.subscribe },
    close: poller.close,
  };
};

export type Beszel = ReturnType<typeof openBeszel>;
