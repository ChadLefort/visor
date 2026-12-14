import { getLogger } from '@logtape/logtape';
import { FRAME_SYSTEMS_MAX, NO_FRAME_SERVERS } from '@visor/shared/frame/frame-servers';
import type { FrameServers } from '@visor/shared/frame/frame-servers';
import { BESZEL_POLL_MS, serverAlerts, serverNotices } from '@visor/shared/integrations/beszel';
import type {
  BeszelSettingsView,
  BeszelStatus,
  BeszelUpdate,
  ContainerDetail,
  ContainerInspect,
  ContainerLogs,
  ContainersOverview,
  ServerAlert,
  ServerDetail,
  ServerRange,
  ServersOverview,
} from '@visor/shared/integrations/beszel';
import { BUSY_CONTAINERS } from '@visor/shared/integrations/beszel-system';
import type {
  BusyContainer,
  FleetContainer,
  ServerContainer,
  ServerSeries,
  ServerSystem,
} from '@visor/shared/integrations/beszel-system';
import { RequestError } from '@visor/shared/responses';

import { createPromiseCache } from '~/server/cache/promises';
import { connected, failing, NOT_SET_UP } from '~/server/connectors/connection';
import type { SecretRow } from '~/server/database/secret-rows';

import { createBeszelClient, pocketInstant, tokenExpiry } from './client';
import type { ContainerEntry, ContainerRecord, StatsRecord } from './client';
import { applyBeszelUpdate, createBeszelConfigStore } from './config';
import { parseContainerInspect, sanitizeContainerLogs } from './inspect';
import {
  bySystem,
  containerSeriesOf,
  containersOf,
  RANGE_RECORDS,
  seriesOf,
  systemOf,
  topContainerHistoryOf,
} from './readings';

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
};

type Snapshot = {
  url: string;
  readAt: number;
  systems: ServerSystem[];
  records: StatsRecord[];
  hour: Map<string, ServerSeries>;
  containers: Map<string, ServerContainer[]>;
};

const message = (error: unknown) =>
  error instanceof RequestError ? error.message : 'Beszel did not answer.';

const latestContainers = (
  records: readonly ContainerRecord[],
  entries: readonly ContainerEntry[],
) => {
  const latestReadings = new Map<string, ContainerRecord['stats']>();

  // Newest first, so each system's first record is the one that counts.
  for (const record of records) {
    if (!latestReadings.has(record.system)) {
      latestReadings.set(record.system, record.stats);
    }
  }

  const entriesBySystem = bySystem(entries);
  const systemIds = new Set([...latestReadings.keys(), ...entriesBySystem.keys()]);
  const latest = new Map<string, ServerContainer[]>();

  for (const systemId of systemIds) {
    const merged = containersOf(
      latestReadings.get(systemId) ?? [],
      entriesBySystem.get(systemId) ?? [],
    );

    if (merged.length) {
      latest.set(systemId, merged);
    }
  }

  return latest;
};

// A minute back from the newest record kept, for one that landed late, or the whole hour.
const hourSince = (kept: readonly StatsRecord[], now: number) => {
  const newest = kept.at(-1);

  return Math.max(now - HOUR_READ_MS, newest ? pocketInstant(newest.created) - MINUTE : 0);
};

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

  const [systems, details, fresh, containers, entries] = await Promise.all([
    client.systems(),
    // Details only add hardware names; a hub that hides them still shows the rest.
    client.details().catch(() => []),
    client.stats('1m', hourSince(kept, now)),
    client.containers(now - CONTAINER_READ_MS),
    client.containerEntries().catch(() => []),
  ]);

  const records = mergeHour(kept, fresh, now);
  const stats = bySystem(records);
  const latest = latestContainers(containers, entries);
  const detailsById = new Map(details.map((record) => [record.id, record]));

  return {
    url,
    readAt: now,
    systems: systems.map((record) =>
      systemOf(
        record,
        detailsById.get(record.id),
        stats.get(record.id)?.at(-1)?.stats,
        latest.get(record.id),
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
    alerts: (
      systems: readonly ServerSystem[],
      containers: ReadonlyMap<string, readonly ServerContainer[]>,
    ) => {
      const current = new Set<string>();

      const alerts = serverAlerts(
        systems,
        (key) => {
          current.add(key);

          if (!seen.has(key)) {
            seen.set(key, new Date(now()).toISOString());
          }

          return seen.get(key) ?? '';
        },
        containers,
      );

      for (const key of seen.keys()) {
        if (!current.has(key)) {
          seen.delete(key);
        }
      }

      return alerts;
    },
    clear: () => seen.clear(),
  };
};

const allFleetContainers = (snapshot: Snapshot): FleetContainer[] =>
  snapshot.systems
    .flatMap((system) =>
      (snapshot.containers.get(system.id) ?? []).map((container) => ({
        ...container,
        systemId: system.id,
        system: system.name,
      })),
    )
    .sort((a, b) => b.cpu - a.cpu || b.memory - a.memory || a.name.localeCompare(b.name));

const busiest = (snapshot: Snapshot): BusyContainer[] =>
  allFleetContainers(snapshot).slice(0, BUSY_CONTAINERS);

type Client = ReturnType<typeof createBeszelClient>;

type PollerParts = {
  config: ReturnType<typeof createBeszelConfigStore>;
  client: Client;
  now: () => number;
};

const createPoller = ({ config, client, now }: PollerParts) => {
  const clock = createAlertClock(now);
  const listeners = new Set<() => void>();
  let snapshot: Snapshot | undefined;
  let alerts: ServerAlert[] = [];
  let lastError: string | undefined;
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const poll = async () => {
    const saved = await config.read().catch(() => ({ url: undefined }));

    if (!saved.url || !(await client.configured())) {
      snapshot = undefined;
      lastError = undefined;
    } else {
      try {
        snapshot = await readSnapshot(client, saved.url, now(), snapshot);
        lastError = undefined;
      } catch (error) {
        // The last reading stays for the page and the frame; the status says why it's old.
        lastError = message(error);
        logger.warning('Beszel could not be read: {error}', { error: lastError });
      }
    }

    alerts = snapshot ? clock.alerts(snapshot.systems, snapshot.containers) : [];

    for (const listener of listeners) {
      listener();
    }
  };

  const refresh = () => {
    running ??= poll().finally(() => {
      running = undefined;
    });

    return running;
  };

  const reset = () => {
    snapshot = undefined;
    clock.clear();
  };

  return {
    refresh,
    start: () => {
      timer ??= setInterval(() => void refresh(), BESZEL_POLL_MS);
      void refresh();
    },
    snapshot: () => snapshot,
    error: () => lastError,
    alerts: () => alerts,
    current: async () => {
      if (!snapshot && (await client.configured())) {
        await refresh();
      }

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

const createRangeReads = (client: Client, now: () => number) => {
  const statsCache = createPromiseCache<string, StatsRecord[]>({
    ttlMs: MINUTE,
    maxEntries: 16,
    now,
  });

  const containerCache = createPromiseCache<string, ContainerRecord[]>({
    ttlMs: MINUTE,
    maxEntries: 16,
    now,
  });

  return {
    spark: async (range: ServerRange, found: Snapshot) => {
      if (range === '1h') {
        return (id: string) => sparkOf(found.hour.get(id) ?? EMPTY_SERIES);
      }

      const { type, span } = RANGE_RECORDS[range];

      const grouped = bySystem(
        await statsCache.read(range, () => client.stats(type, now() - span)),
      );

      return (id: string) => sparkOf(seriesOf(grouped.get(id) ?? []));
    },
    series: async (id: string, range: ServerRange, found: Snapshot) => {
      if (range === '1h') {
        return found.hour.get(id) ?? EMPTY_SERIES;
      }

      const { type, span } = RANGE_RECORDS[range];

      return seriesOf(
        await statsCache.read(`${id}:${range}`, () => client.systemStats(id, type, now() - span)),
      );
    },
    containerRecords: (id: string, range: ServerRange) => {
      const { type, span } = RANGE_RECORDS[range];

      return containerCache.read(`${id}:${range}`, () =>
        client.systemContainerStats(id, type, now() - span).catch(() => []),
      );
    },
    clear: () => {
      statsCache.clear();
      containerCache.clear();
    },
  };
};

const frameServers = (poller: Poller): FrameServers => {
  const snapshot = poller.snapshot();

  if (!snapshot) {
    return NO_FRAME_SERVERS;
  }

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

  if (error || !snapshot) {
    return { connected: false, error: error ?? 'Beszel did not answer.' };
  }

  return { connected: true, systems: snapshot.systems.length };
};

const connectionOf = (tokenSet: boolean, status: BeszelStatus | undefined) => {
  if (!tokenSet || !status) return NOT_SET_UP;

  return status.connected ? connected('Connected') : failing("Can't reach it");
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
    connection: connectionOf(Boolean(token), status),
  };
};

/**
 * The Beszel connector: its settings, and its systems read every minute for the Servers page, the
 * frame and Needs you. The token stays on the server; pages get numbers only.
 */
const serversOverview = async (
  poller: Poller,
  ranges: ReturnType<typeof createRangeReads>,
  range: ServerRange,
): Promise<ServersOverview> => {
  const found = await poller.current();
  const error = poller.error();

  if (!found) {
    return { connected: false, ...(error ? { error } : {}), range, systems: [], notices: [] };
  }

  const cpu = await ranges.spark(range, found);

  return {
    connected: !error,
    url: found.url,
    readAt: new Date(found.readAt).toISOString(),
    ...(error ? { error } : {}),
    range,
    systems: found.systems.map((system) => ({ ...system, spark: cpu(system.id) })),
    notices: serverNotices(found.systems, found.containers),
    containers: busiest(found),
  };
};

const containersOverview = async (poller: Poller): Promise<ContainersOverview> => {
  const found = await poller.current();
  const error = poller.error();

  if (!found) {
    return { connected: false, ...(error ? { error } : {}), systems: [], containers: [] };
  }

  return {
    connected: !error,
    url: found.url,
    readAt: new Date(found.readAt).toISOString(),
    ...(error ? { error } : {}),
    systems: found.systems.map(({ id, name, status, podman }) => ({
      id,
      name,
      status,
      ...(podman ? { podman: true } : {}),
    })),
    containers: allFleetContainers(found),
  };
};

const findContainer = async (poller: Poller, systemId: string, containerRef: string) => {
  const found = await poller.current();
  const system = found?.systems.find((item) => item.id === systemId);

  if (!found || !system) {
    throw new RequestError('not-found', 'Beszel has no such system.');
  }

  const container = (found.containers.get(systemId) ?? []).find(
    (item) => item.id === containerRef || item.name === containerRef,
  );

  if (!container) {
    throw new RequestError('not-found', 'Beszel has no such container.');
  }

  return { found, system, container };
};

type RangeReads = ReturnType<typeof createRangeReads>;

const serverDetail = async (
  poller: Poller,
  ranges: RangeReads,
  id: string,
  range: ServerRange,
): Promise<ServerDetail> => {
  const found = await poller.current();
  const system = found?.systems.find((item) => item.id === id);

  if (!found || !system) {
    throw new RequestError('not-found', 'Beszel has no such system.');
  }

  const containers = found.containers.get(id) ?? [];

  const [series, containerRecords] = await Promise.all([
    ranges.series(id, range, found),
    containers.length ? ranges.containerRecords(id, range) : Promise.resolve([]),
  ]);

  const containerSeries = topContainerHistoryOf(containerRecords, containers);

  return {
    url: found.url,
    readAt: new Date(found.readAt).toISOString(),
    range,
    system,
    series,
    containers,
    ...(containerSeries ? { containerSeries } : {}),
  };
};

const readContainerDetail = async (
  poller: Poller,
  ranges: RangeReads,
  systemId: string,
  containerRef: string,
  range: ServerRange,
): Promise<ContainerDetail> => {
  const { found, system, container } = await findContainer(poller, systemId, containerRef);
  const records = await ranges.containerRecords(systemId, range);

  return {
    url: found.url,
    readAt: new Date(found.readAt).toISOString(),
    range,
    system: {
      id: system.id,
      name: system.name,
      status: system.status,
      ...(system.podman ? { podman: true } : {}),
    },
    container,
    series: containerSeriesOf(records, container.name),
  };
};

const readContainerLogs = async (
  poller: Poller,
  client: Client,
  systemId: string,
  containerId: string,
): Promise<ContainerLogs> => {
  const { container } = await findContainer(poller, systemId, containerId);

  if (container.id !== containerId) {
    throw new RequestError('not-found', 'Beszel has no such container.');
  }

  try {
    const { logs, truncated } = sanitizeContainerLogs(
      await client.containerLogs(systemId, containerId),
    );

    return { available: true, logs, ...(truncated ? { truncated: true } : {}) };
  } catch (error) {
    const reason =
      error instanceof RequestError && error.code === 'not-found' ? error.message : message(error);

    return { available: false, logs: '', reason };
  }
};

const readContainerInfo = async (
  poller: Poller,
  client: Client,
  systemId: string,
  containerId: string,
): Promise<ContainerInspect> => {
  const { container } = await findContainer(poller, systemId, containerId);

  if (container.id !== containerId) {
    throw new RequestError('not-found', 'Beszel has no such container.');
  }

  try {
    const info = parseContainerInspect(
      await client.containerInfo(systemId, containerId),
      containerId,
    );

    if (!info) {
      return { available: false, reason: 'Beszel returned no readable container info.' };
    }

    return { available: true, info };
  } catch (error) {
    const reason =
      error instanceof RequestError && error.code === 'not-found' ? error.message : message(error);

    return { available: false, reason };
  }
};

export const openBeszel = ({ row, fetch, now = Date.now }: BeszelOptions) => {
  const config = createBeszelConfigStore(row);
  const client = createBeszelClient(config.read, fetch);
  const poller = createPoller({ config, client, now });
  const ranges = createRangeReads(client, now);

  return {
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
    containers: () => containersOverview(poller),
    detail: (id: string, range: ServerRange) => serverDetail(poller, ranges, id, range),
    containerDetail: (systemId: string, containerRef: string, range: ServerRange) =>
      readContainerDetail(poller, ranges, systemId, containerRef, range),
    containerLogs: (systemId: string, containerId: string) =>
      readContainerLogs(poller, client, systemId, containerId),
    containerInfo: (systemId: string, containerId: string) =>
      readContainerInfo(poller, client, systemId, containerId),
    alerts: poller.alerts,
    frame: { snapshot: () => frameServers(poller), subscribe: poller.subscribe },
    close: poller.close,
  };
};

export type Beszel = ReturnType<typeof openBeszel>;
