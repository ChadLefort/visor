import type { ServerRange } from '@visor/shared/integrations/beszel';
import { SERVER_TEXT_MAX } from '@visor/shared/integrations/beszel-system';
import type {
  ServerContainer,
  ServerSeries,
  ServerSystem,
  ServerUsage,
} from '@visor/shared/integrations/beszel-system';

import { pocketInstant } from './client';
import type {
  ContainerReading,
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

export const RANGE_RECORDS: Record<ServerRange, { type: RecordType; span: number }> = {
  '1h': { type: '1m', span: HOUR },
  '12h': { type: '10m', span: 12 * HOUR },
  '24h': { type: '20m', span: 24 * HOUR },
  '1w': { type: '120m', span: 7 * 24 * HOUR },
  '30d': { type: '480m', span: 30 * 24 * HOUR },
};

const MAX_POINTS = 120;

const tenth = (value: number) => Math.round(value * 10) / 10;

const memoryOf = (stats: Stats): ServerUsage | undefined => {
  const [total, used] = stats.mem ?? [];

  if (total && used !== undefined) return { used, total };

  return stats.m > 0
    ? { used: Math.round(stats.mu * GIB), total: Math.round(stats.m * GIB) }
    : undefined;
};

const swapOf = (stats: Stats): ServerUsage | undefined => {
  if (stats.swap?.[0]) return { total: stats.swap[0], used: stats.swap[1] };

  return stats.s
    ? { used: Math.round((stats.su ?? 0) * GIB), total: Math.round(stats.s * GIB) }
    : undefined;
};

/** Bytes a second each way, from newer agents' bytes or older agents' megabytes. */
const networkOf = (stats: Stats) =>
  stats.b
    ? { sent: stats.b[0], recv: stats.b[1] }
    : { sent: Math.round((stats.ns ?? 0) * MIB), recv: Math.round((stats.nr ?? 0) * MIB) };

const diskIoOf = (stats: Stats) =>
  stats.dio
    ? { read: stats.dio[0], write: stats.dio[1] }
    : { read: Math.round((stats.dr ?? 0) * MIB), write: Math.round((stats.dw ?? 0) * MIB) };

const optional = <K extends string, V>(key: K, value: V | undefined) => {
  const field: Partial<Record<K, V>> = {};

  if (value !== undefined) field[key] = value;

  return field;
};

export const systemOf = (
  record: SystemRecord,
  details: DetailsRecord | undefined,
  latest: Stats | undefined,
  containers: number | undefined,
): ServerSystem => {
  const info = record.info ?? undefined;

  const disks = Object.entries(info?.efs ?? {}).map(([name, percent]) => ({
    name: name.slice(0, SERVER_TEXT_MAX),
    percent: tenth(percent),
  }));

  const network = latest && networkOf(latest);

  return {
    id: record.id,
    name: record.name.slice(0, SERVER_TEXT_MAX),
    status: record.status,
    ...optional('uptime', info?.u),
    cpu: tenth(info?.cpu ?? latest?.cpu ?? 0),
    ...optional('load', info?.la),
    ...optional('cores', details?.cores ?? info?.c),
    memoryPercent: tenth(info?.mp ?? latest?.mp ?? 0),
    ...optional('memory', latest && memoryOf(latest)),
    ...optional('swap', latest && swapOf(latest)),
    diskPercent: tenth(info?.dp ?? latest?.dp ?? 0),
    ...optional(
      'disk',
      latest && latest.d > 0
        ? { used: Math.round(latest.du * GIB), total: Math.round(latest.d * GIB) }
        : undefined,
    ),
    ...(disks.length ? { disks: disks.slice(0, 16) } : {}),
    ...optional('network', network),
    ...optional('temperature', info?.dt ? tenth(info.dt) : undefined),
    ...optional('containers', containers),
    ...optional('os', details?.os_name?.slice(0, SERVER_TEXT_MAX)),
    ...optional('cpuModel', details?.cpu?.slice(0, SERVER_TEXT_MAX)),
    ...optional('agent', info?.v?.slice(0, SERVER_TEXT_MAX)),
    updatedAt: new Date(pocketInstant(record.updated) || 0).toISOString(),
  };
};

export const seriesOf = (records: readonly StatsRecord[]): ServerSeries => {
  const series: ServerSeries = {
    at: [],
    cpu: [],
    memory: [],
    recv: [],
    sent: [],
    read: [],
    write: [],
  };

  for (const { created, stats } of records.slice(-MAX_POINTS)) {
    const network = networkOf(stats);
    const io = diskIoOf(stats);

    series.at.push(pocketInstant(created));
    series.cpu.push(tenth(stats.cpu));
    series.memory.push(memoryOf(stats)?.used ?? 0);
    series.recv.push(network.recv);
    series.sent.push(network.sent);
    series.read.push(io.read);
    series.write.push(io.write);
  }

  return series;
};

export const bySystem = <T extends { system: string }>(records: readonly T[]) => {
  const grouped = new Map<string, T[]>();

  for (const record of records) {
    grouped.set(record.system, [...(grouped.get(record.system) ?? []), record]);
  }

  return grouped;
};

export const containersOf = (readings: readonly ContainerReading[]): ServerContainer[] =>
  readings
    .map((reading) => {
      const network = reading.b
        ? { sent: reading.b[0], recv: reading.b[1] }
        : { sent: Math.round((reading.ns ?? 0) * MIB), recv: Math.round((reading.nr ?? 0) * MIB) };

      return {
        name: reading.n.slice(0, SERVER_TEXT_MAX),
        cpu: Math.round(reading.c * 100) / 100,
        memory: Math.round(reading.m * MIB),
        ...network,
      };
    })
    .sort((a, b) => b.cpu - a.cpu || b.memory - a.memory || a.name.localeCompare(b.name))
    .slice(0, 500);
