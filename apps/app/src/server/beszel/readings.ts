import type { ServerRange } from '@visor/shared/integrations/beszel';
import { summarizeTemperatures } from '@visor/shared/integrations/beszel-format';
import { SERVER_TEXT_MAX } from '@visor/shared/integrations/beszel-system';
import type {
  ContainerHealth,
  ContainerHistory,
  ContainerSeries,
  ServerContainer,
  ServerSeries,
  ServerSystem,
  ServerUsage,
} from '@visor/shared/integrations/beszel-system';

import { pocketInstant } from './client';
import type {
  ContainerEntry,
  ContainerReading,
  ContainerRecord,
  DetailsRecord,
  RecordType,
  Stats,
  StatsRecord,
  SystemRecord,
} from './client';

const HOUR = 60 * 60_000;

/** Beszel's GB and MB are binary. */
const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const CONTAINER_FRESH_MS = 70_000;

export const RANGE_RECORDS: Record<ServerRange, { type: RecordType; span: number }> = {
  '1h': { type: '1m', span: HOUR },
  '12h': { type: '10m', span: 12 * HOUR },
  '24h': { type: '20m', span: 24 * HOUR },
  '1w': { type: '120m', span: 7 * 24 * HOUR },
  '30d': { type: '480m', span: 30 * 24 * HOUR },
};

const MAX_POINTS = 120;
const TOP_CONTAINER_SERIES = 5;

const tenth = (value: number) => Math.round(value * 10) / 10;

const HEALTH_BY_CODE: readonly ContainerHealth[] = ['none', 'starting', 'healthy', 'unhealthy'];

const containerHealthOf = (code: number): ContainerHealth => HEALTH_BY_CODE[code] ?? 'none';

const memoryOf = (stats: Stats): ServerUsage | undefined => {
  const [total, used] = stats.mem ?? [];

  if (total && used !== undefined) return { used, total };

  return stats.m > 0
    ? { used: Math.round(stats.mu * GIB), total: Math.round(stats.m * GIB) }
    : undefined;
};

const memoryCacheOf = (stats: Stats): number | undefined => {
  const cache = (stats.mem?.[2] ?? 0) + (stats.mem?.[3] ?? 0);

  return cache > 0 ? Math.round(cache) : undefined;
};

const swapOf = (stats: Stats): ServerUsage | undefined => {
  if (stats.swap?.[0]) return { total: stats.swap[0], used: stats.swap[1] };

  return stats.s
    ? { used: Math.round((stats.su ?? 0) * GIB), total: Math.round(stats.s * GIB) }
    : undefined;
};

const networkOf = (stats: Stats) =>
  stats.b
    ? { sent: stats.b[0], recv: stats.b[1] }
    : { sent: Math.round((stats.ns ?? 0) * MIB), recv: Math.round((stats.nr ?? 0) * MIB) };

const diskIoOf = (stats: Stats) =>
  stats.dio
    ? { read: stats.dio[0], write: stats.dio[1] }
    : { read: Math.round((stats.dr ?? 0) * MIB), write: Math.round((stats.dw ?? 0) * MIB) };

type ExtraFsReading = NonNullable<NonNullable<Stats['efs']>[string]>;

type ServerDisk = NonNullable<ServerSystem['disks']>[number];

const diskRateOf = (bytes: number | undefined, megabytes: number | undefined) => {
  const rate = bytes ?? (megabytes !== undefined ? Math.round(megabytes * MIB) : undefined);

  return rate !== undefined && rate > 0 ? rate : undefined;
};

const diskOf = (
  name: string,
  infoPercent: number | undefined,
  extra: ExtraFsReading | undefined,
): ServerDisk | undefined => {
  const total = extra?.d && extra.d > 0 ? Math.round(extra.d * GIB) : undefined;
  const used = total !== undefined ? Math.round((extra?.du ?? 0) * GIB) : undefined;
  const fallback = total && used !== undefined ? tenth((used / total) * 100) : undefined;
  const percent = infoPercent !== undefined ? tenth(infoPercent) : fallback;

  if (percent === undefined) return undefined;

  const read = diskRateOf(extra?.rb, extra?.r);
  const write = diskRateOf(extra?.wb, extra?.w);

  return {
    name: name.slice(0, SERVER_TEXT_MAX),
    percent,
    ...(used !== undefined && total !== undefined ? { used, total } : {}),
    ...(read !== undefined ? { read } : {}),
    ...(write !== undefined ? { write } : {}),
  };
};

const disksOf = (info: SystemRecord['info'], latest: Stats | undefined) => {
  const names = [...new Set([...Object.keys(info?.efs ?? {}), ...Object.keys(latest?.efs ?? {})])];

  return names
    .slice(0, 16)
    .map((name) => diskOf(name, info?.efs?.[name], latest?.efs?.[name] ?? undefined))
    .filter((disk): disk is ServerDisk => disk !== undefined);
};

const temperaturesOf = (latest: Stats | undefined) => {
  const entries = Object.entries(latest?.t ?? {})
    .filter(([, value]) => Number.isFinite(value) && value > -100 && value < 250)
    .map(([name, celsius]) => ({
      name: name.slice(0, SERVER_TEXT_MAX),
      celsius: tenth(celsius),
    }))
    .sort((a, b) => b.celsius - a.celsius || a.name.localeCompare(b.name))
    .slice(0, 32);

  return entries.length ? entries : undefined;
};

const peakTemperatureOf = (stats: Stats) => {
  const values = Object.values(stats.t ?? {}).filter(
    (value) => Number.isFinite(value) && value > -100 && value < 250,
  );

  return values.length ? tenth(Math.max(...values)) : undefined;
};

const gpusOf = (latest: Stats | undefined) => {
  const entries = Object.entries(latest?.g ?? {})
    .slice(0, 8)
    .map(([id, gpu]) => {
      const memory =
        gpu.mt && gpu.mt > 0
          ? { used: Math.round((gpu.mu ?? 0) * MIB), total: Math.round(gpu.mt * MIB) }
          : undefined;

      const power = gpu.p ?? gpu.pp;

      return {
        id: id.slice(0, SERVER_TEXT_MAX),
        name: gpu.n.slice(0, SERVER_TEXT_MAX),
        usage: tenth(gpu.u),
        ...(memory ? { memory } : {}),
        ...(power !== undefined && power > 0 ? { power: tenth(power) } : {}),
      };
    });

  return entries.length ? entries : undefined;
};

const peakGpuOf = (stats: Stats) => {
  const values = Object.values(stats.g ?? {}).map((gpu) => gpu.u);

  return values.length ? tenth(Math.max(...values)) : undefined;
};

const servicesOf = (sv: [number, number] | undefined) => {
  if (!sv || sv[0] <= 0) return undefined;

  return { total: Math.trunc(sv[0]), failed: Math.max(0, Math.trunc(sv[1])) };
};

const updatesOf = (pu: number[] | undefined) => {
  const total = pu?.[0];

  if (total === undefined || total <= 0) return undefined;

  const security = pu?.[1];

  return {
    total: Math.trunc(total),
    ...(security !== undefined && security > 0 ? { security: Math.trunc(security) } : {}),
  };
};

const optional = <K extends string, V>(key: K, value: V | undefined) => {
  const field: Partial<Record<K, V>> = {};

  if (value !== undefined) field[key] = value;

  return field;
};

const rootDiskOf = (latest: Stats | undefined): ServerUsage | undefined =>
  latest && latest.d > 0
    ? { used: Math.round(latest.du * GIB), total: Math.round(latest.d * GIB) }
    : undefined;

const systemResourcesOf = (info: SystemRecord['info'], latest: Stats | undefined) => {
  const disks = disksOf(info, latest);
  const temperatures = temperaturesOf(latest);

  return {
    cpu: tenth(info?.cpu ?? latest?.cpu ?? 0),
    ...optional('load', info?.la ?? latest?.la),
    memoryPercent: tenth(info?.mp ?? latest?.mp ?? 0),
    ...optional('memory', latest && memoryOf(latest)),
    ...optional('memoryCache', latest && memoryCacheOf(latest)),
    ...optional('swap', latest && swapOf(latest)),
    diskPercent: tenth(info?.dp ?? latest?.dp ?? 0),
    ...optional('disk', rootDiskOf(latest)),
    ...(disks.length ? { disks } : {}),
    ...optional('network', latest && networkOf(latest)),
    ...optional('temperature', info?.dt ? tenth(info.dt) : temperatures?.[0]?.celsius),
    ...optional('temperatures', temperatures),
    ...optional('thermal', temperatures && summarizeTemperatures(temperatures)),
    ...optional('gpus', gpusOf(latest)),
  };
};

const systemMetadataOf = (
  info: SystemRecord['info'],
  details: DetailsRecord | undefined,
  containers: readonly ServerContainer[] | undefined,
) => {
  const unhealthyContainers = containers?.filter((item) => item.health === 'unhealthy').length;
  const updatableContainers = containers?.filter((item) => item.updatable).length;
  const podman = details?.podman ?? info?.p;
  const hostname = details?.hostname ?? info?.h;
  const kernel = details?.kernel ?? info?.k;

  return {
    ...optional('cores', details?.cores ?? info?.c),
    ...optional('containers', containers?.length),
    ...(unhealthyContainers ? { unhealthyContainers } : {}),
    ...(updatableContainers ? { updatableContainers } : {}),
    ...(podman ? { podman: true } : {}),
    ...optional('services', servicesOf(info?.sv)),
    ...optional('updates', updatesOf(info?.pu)),
    ...optional('hostname', hostname?.slice(0, SERVER_TEXT_MAX)),
    ...optional('kernel', kernel?.slice(0, SERVER_TEXT_MAX)),
    ...optional('arch', details?.arch?.slice(0, SERVER_TEXT_MAX)),
    ...optional('os', details?.os_name?.slice(0, SERVER_TEXT_MAX)),
    ...optional('cpuModel', details?.cpu?.slice(0, SERVER_TEXT_MAX)),
    ...optional('agent', info?.v?.slice(0, SERVER_TEXT_MAX)),
  };
};

export const systemOf = (
  record: SystemRecord,
  details: DetailsRecord | undefined,
  latest: Stats | undefined,
  containers: readonly ServerContainer[] | undefined,
): ServerSystem => {
  const info = record.info ?? undefined;

  return {
    id: record.id,
    name: record.name.slice(0, SERVER_TEXT_MAX),
    status: record.status,
    ...optional('uptime', info?.u),
    ...systemResourcesOf(info, latest),
    ...systemMetadataOf(info, details, containers),
    updatedAt: new Date(pocketInstant(record.updated) || 0).toISOString(),
  };
};

export const seriesOf = (records: readonly StatsRecord[]): ServerSeries => {
  const sliced = records.slice(-MAX_POINTS);

  const series: ServerSeries = {
    at: [],
    cpu: [],
    memory: [],
    recv: [],
    sent: [],
    read: [],
    write: [],
  };

  const temperature: number[] = [];
  const gpu: number[] = [];
  const load: number[] = [];
  let hasTemperature = false;
  let hasGpu = false;
  let hasLoad = false;

  for (const { created, stats } of sliced) {
    const network = networkOf(stats);
    const io = diskIoOf(stats);
    const temp = peakTemperatureOf(stats);
    const gpuUsage = peakGpuOf(stats);
    const loadOne = stats.la?.[0];

    series.at.push(pocketInstant(created));
    series.cpu.push(tenth(stats.cpu));
    series.memory.push(memoryOf(stats)?.used ?? 0);
    series.recv.push(network.recv);
    series.sent.push(network.sent);
    series.read.push(io.read);
    series.write.push(io.write);

    if (temp !== undefined) hasTemperature = true;

    temperature.push(temp ?? 0);

    if (gpuUsage !== undefined) hasGpu = true;

    gpu.push(gpuUsage ?? 0);

    if (loadOne !== undefined) hasLoad = true;

    load.push(loadOne !== undefined ? tenth(loadOne) : 0);
  }

  if (hasTemperature) series.temperature = temperature;

  if (hasGpu) series.gpu = gpu;

  if (hasLoad) series.load = load;

  return series;
};

export const bySystem = <T extends { system: string }>(records: readonly T[]) => {
  const grouped = new Map<string, T[]>();

  for (const record of records) {
    grouped.set(record.system, [...(grouped.get(record.system) ?? []), record]);
  }

  return grouped;
};

const freshEntriesOf = (entries: readonly ContainerEntry[]) => {
  const newest = entries.reduce((max, item) => Math.max(max, item.updated), 0);

  if (newest <= 0) return entries;

  return entries.filter((item) => item.updated <= 0 || newest - item.updated < CONTAINER_FRESH_MS);
};

const containerFromReading = (reading: ContainerReading): ServerContainer => {
  const network = reading.b
    ? { sent: reading.b[0], recv: reading.b[1] }
    : { sent: Math.round((reading.ns ?? 0) * MIB), recv: Math.round((reading.nr ?? 0) * MIB) };

  return {
    name: reading.n.slice(0, SERVER_TEXT_MAX),
    cpu: Math.round(reading.c * 100) / 100,
    memory: Math.round(reading.m * MIB),
    ...network,
  };
};

const withEntryMetadata = (base: ServerContainer, entry: ContainerEntry): ServerContainer => ({
  ...base,
  ...(entry.id ? { id: entry.id.slice(0, SERVER_TEXT_MAX) } : {}),
  ...(entry.image ? { image: entry.image.slice(0, SERVER_TEXT_MAX) } : {}),
  ...(entry.status ? { status: entry.status.slice(0, SERVER_TEXT_MAX) } : {}),
  health: containerHealthOf(entry.health),
  ...(entry.ports ? { ports: entry.ports.slice(0, SERVER_TEXT_MAX) } : {}),
  ...(entry.updatable ? { updatable: true } : {}),
  ...(entry.updated > 0 ? { updatedAt: new Date(entry.updated).toISOString() } : {}),
});

export const containersOf = (
  readings: readonly ContainerReading[],
  entries: readonly ContainerEntry[] = [],
): ServerContainer[] => {
  const freshEntries = freshEntriesOf(entries);
  const entryByName = new Map(freshEntries.map((entry) => [entry.name, entry]));
  const seen = new Set<string>();
  const merged: ServerContainer[] = [];

  for (const reading of readings) {
    seen.add(reading.n);

    const base = containerFromReading(reading);
    const entry = entryByName.get(reading.n);

    merged.push(entry ? withEntryMetadata(base, entry) : base);
  }

  for (const entry of freshEntries) {
    if (seen.has(entry.name)) continue;

    merged.push(
      withEntryMetadata(
        {
          name: entry.name.slice(0, SERVER_TEXT_MAX),
          cpu: Math.round(entry.cpu * 100) / 100,
          memory: Math.round(entry.memory * MIB),
          recv: Math.round(entry.net),
          sent: 0,
        },
        entry,
      ),
    );
  }

  return merged
    .sort((a, b) => b.cpu - a.cpu || b.memory - a.memory || a.name.localeCompare(b.name))
    .slice(0, 500);
};

export const containerSeriesOf = (
  records: readonly ContainerRecord[],
  name: string,
): ContainerSeries => {
  const series: ContainerSeries = { at: [], cpu: [], memory: [], recv: [], sent: [] };

  for (const { created, stats } of records.slice(-MAX_POINTS)) {
    const reading = stats.find((item) => item.n === name);

    if (!reading) continue;

    const item = containerFromReading(reading);

    series.at.push(pocketInstant(created));
    series.cpu.push(item.cpu);
    series.memory.push(item.memory);
    series.recv.push(item.recv);
    series.sent.push(item.sent);
  }

  return series;
};

export const topContainerHistoryOf = (
  records: readonly ContainerRecord[],
  containers: readonly ServerContainer[],
): ContainerHistory | undefined => {
  const sliced = records.slice(-MAX_POINTS);

  if (!sliced.length || !containers.length) return undefined;

  const picked = containers.slice(0, TOP_CONTAINER_SERIES).map((item) => item.name);
  const at = sliced.map((record) => pocketInstant(record.created));

  const items = picked.map((name) => {
    const cpu: number[] = [];
    const memory: number[] = [];

    for (const record of sliced) {
      const reading = record.stats.find((entry) => entry.n === name);

      cpu.push(reading ? Math.round(reading.c * 100) / 100 : 0);
      memory.push(reading ? Math.round(reading.m * MIB) : 0);
    }

    return { name, cpu, memory };
  });

  return { at, items };
};
