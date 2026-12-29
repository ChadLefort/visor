import { amount, BYTE_UNITS, formatBytes, unitFor } from '../bytes';
import {
  DISK_FULL_PERCENT,
  DISK_WARN_PERCENT,
  TEMP_GROUP_THRESHOLD,
  TEMP_HOT_C,
  TEMP_WARN_C,
} from './beszel-system';
import type {
  ContainerHealth,
  ServerSystem,
  ServerTemperature,
  ThermalSummary,
} from './beszel-system';

export const formatUsage = ({ used, total }: { used: number; total: number }) => {
  const unit = unitFor(total);
  const size = 1024 ** unit;

  return `${amount(used / size)} of ${amount(total / size)} ${BYTE_UNITS[unit]}`;
};

export const formatRate = (bytes: number) => `${formatBytes(bytes)}/s`;

const formatUptime = (seconds: number) => {
  const [count, unit] =
    seconds >= 86_400
      ? [Math.floor(seconds / 86_400), 'day']
      : seconds >= 3600
        ? [Math.floor(seconds / 3600), 'hour']
        : [Math.max(1, Math.floor(seconds / 60)), 'minute'];

  return `Up ${count} ${unit}${count === 1 ? '' : 's'}`;
};

export const formatPercent = (value: number) => `${Math.round(value)}%`;

export const meterTone = (percent: number) => {
  if (percent >= DISK_FULL_PERCENT) return 'danger';

  return percent >= DISK_WARN_PERCENT ? 'warning' : 'normal';
};

export const NICE_BYTE_STEPS = [1, 2, 4, 5, 8, 10, 20, 40, 50, 80, 100, 200, 400, 500, 800, 1000];

export const cpuAxisTop = (values: readonly number[]) => {
  const peak = Math.max(10, ...values);

  if (peak <= 10) return 10;

  if (peak <= 25) return 25;

  return peak <= 50 ? 50 : Math.ceil(peak / 20) * 20;
};

export const niceBytes = (largest: number) => {
  const unit = unitFor(largest);
  const size = 1024 ** unit;
  const step = NICE_BYTE_STEPS.find((candidate) => candidate * size >= largest) ?? 1024;

  return step * size;
};

const SHORT_RANGES = new Set(['1h', '12h', '24h']);

export const timeLabel = (range: string) => {
  const format = SHORT_RANGES.has(range)
    ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
    : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

  return (at: number) => format.format(at);
};

const formatCores = (cores: number) => `${cores} ${cores === 1 ? 'core' : 'cores'}`;

export const formatLoad = ([oneMinute]: readonly [number, number, number]) =>
  `load ${oneMinute.toFixed(1)}`;

export const cpuDetail = ({ cores, load }: Pick<ServerSystem, 'cores' | 'load'>) =>
  [cores && formatCores(cores), load && formatLoad(load)].filter(Boolean).join(' · ');

export const swapMeter = ({ swap }: Pick<ServerSystem, 'swap'>) =>
  swap && swap.total > 0
    ? { percent: (swap.used / swap.total) * 100, detail: formatUsage(swap) }
    : undefined;

export const serverFacts = ({
  os,
  cores,
  memory,
  agent,
}: Pick<ServerSystem, 'os' | 'cores' | 'memory' | 'agent'>) =>
  [
    os,
    cores && formatCores(cores),
    memory && formatBytes(memory.total),
    agent && `Beszel agent ${agent}`,
  ]
    .filter(Boolean)
    .join(' · ');

export const SERVER_STATUS_TEXT: Record<ServerSystem['status'], string> = {
  up: 'Up',
  down: 'Down',
  paused: 'Paused',
  pending: 'Waiting for its agent',
};

export const statusText = ({ status, uptime }: Pick<ServerSystem, 'status' | 'uptime'>) =>
  status === 'up' && uptime !== undefined ? formatUptime(uptime) : SERVER_STATUS_TEXT[status];

export const CONTAINER_HEALTH_TEXT: Record<ContainerHealth, string> = {
  none: 'No check',
  starting: 'Starting',
  healthy: 'Healthy',
  unhealthy: 'Unhealthy',
};

export const formatTemperature = (celsius: number) => `${Math.round(celsius)} °C`;

export type ThermalTone = 'normal' | 'warning' | 'danger';

export const temperatureTone = (celsius: number): ThermalTone => {
  if (celsius >= TEMP_HOT_C) return 'danger';

  return celsius >= TEMP_WARN_C ? 'warning' : 'normal';
};

export const temperatureCeiling = (values: readonly number[]) =>
  values.length ? Math.max(80, Math.ceil(Math.max(...values) / 10) * 10 + 10) : 100;

export type ThermalStop = { readonly at: number; readonly token: string };

export const SERVER_TEMP_STOPS: readonly ThermalStop[] = [
  { at: 55, token: 'series-first' },
  { at: TEMP_WARN_C, token: 'warning' },
  { at: 78, token: 'orange' },
  { at: TEMP_HOT_C, token: 'danger' },
];

const THERMAL_ZONE_ORDER = [
  'CPU Die',
  'CPU Cores',
  'GPU',
  'SoC',
  'Board PMU',
  'SSD',
  'Battery',
] as const;

const isCalibrationSensor = (name: string) => {
  const lower = name.toLowerCase();

  return lower === 'pmu tcal' || lower.endsWith(' tcal');
};

const THERMAL_ZONE_MATCHERS: readonly (readonly [
  string,
  (lower: string, raw: string) => boolean,
])[] = [
  ['CPU Die', (lower) => lower.startsWith('pmu tdie')],
  ['GPU', (lower) => lower.startsWith('pmu tp') && lower.endsWith('g')],
  ['SoC', (lower) => lower.startsWith('pmu tp') && lower.endsWith('s')],
  ['Board PMU', (lower) => lower.startsWith('pmu tdev')],
  ['CPU Cores', (_, raw) => /^core\s+\d+$/i.test(raw.trim())],
  [
    'SSD',
    (lower) =>
      lower.startsWith('nand') ||
      lower.startsWith('nvme') ||
      lower === 'composite' ||
      lower.includes('ssd'),
  ],
  ['Battery', (lower) => lower.includes('battery') || lower.includes('bat0')],
];

const classifyThermalZone = (name: string): string => {
  const lower = name.toLowerCase();

  return THERMAL_ZONE_MATCHERS.find(([, match]) => match(lower, name))?.[0] ?? name;
};

const zoneDetail = (
  name: string,
  members: readonly ServerTemperature[],
  min: number,
  peak: number,
) => {
  if (members.length > 1) {
    const low = Math.round(min);
    const high = Math.round(peak);

    return low === high
      ? `${members.length} sensors · ${high} °C`
      : `${members.length} sensors · ${low}–${high} °C`;
  }

  const only = members[0]?.name;

  return only && only !== name ? only : undefined;
};

const zoneOrder = (name: string) => {
  const index = (THERMAL_ZONE_ORDER as readonly string[]).indexOf(name);

  return index === -1 ? THERMAL_ZONE_ORDER.length : index;
};

export const summarizeTemperatures = (sensors: readonly ServerTemperature[]): ThermalSummary => {
  const sorted = [...sensors].sort((a, b) => b.celsius - a.celsius || a.name.localeCompare(b.name));

  if (sorted.length <= TEMP_GROUP_THRESHOLD) {
    return {
      zones: sorted.map(({ name, celsius }) => ({ name, peak: celsius, min: celsius, count: 1 })),
      grouped: false,
      total: sorted.length,
    };
  }

  const primary = sorted.filter((sensor) => !isCalibrationSensor(sensor.name));
  const active = primary.length > 0 ? primary : sorted;
  const groups = new Map<string, ServerTemperature[]>();

  for (const sensor of active) {
    const zone = classifyThermalZone(sensor.name);
    const list = groups.get(zone);

    if (list) list.push(sensor);
    else groups.set(zone, [sensor]);
  }

  const zones: ThermalSummary['zones'] = [...groups.entries()]
    .map(([name, members]) => {
      const values = members.map((member) => member.celsius);
      const peak = Math.max(...values);
      const min = Math.min(...values);
      const detail = zoneDetail(name, members, min, peak);

      return { name, peak, min, count: members.length, ...(detail ? { detail } : {}) };
    })
    .sort(
      (a, b) =>
        zoneOrder(a.name) - zoneOrder(b.name) || b.peak - a.peak || a.name.localeCompare(b.name),
    );

  return { zones, grouped: true, total: sorted.length };
};

export const formatContainerCpu = (cpu: number) =>
  cpu < 1 ? `${cpu.toFixed(1)}%` : formatPercent(cpu);

export const shortImage = (image: string) =>
  image.replace(/^docker\.io\/(library\/)?/, '').replace(/^library\//, '');

const STATUS_UNIT_SECONDS: readonly (readonly [string, number])[] = [
  ['mo', 2_592_000],
  ['w', 604_800],
  ['d', 86_400],
  ['h', 3600],
  ['mi', 60],
  ['s', 1],
];

export const statusUptimeSeconds = (status?: string) => {
  if (!status?.startsWith('Up ')) return -1;

  const [, rawCount, rawUnit] = status.split(' ');

  if (!rawCount || !rawUnit) return 0;

  if (rawCount === 'Less') return 30;

  const count = rawCount === 'a' || rawCount === 'an' ? 1 : Number(rawCount);

  if (!Number.isFinite(count)) return 0;

  const lower = rawUnit.toLowerCase();

  for (const [prefix, seconds] of STATUS_UNIT_SECONDS) {
    if (lower.startsWith(prefix)) return count * seconds;
  }

  return 0;
};

export const isContainerStopped = (status?: string) =>
  Boolean(status && /^(Exited|Dead|Created|Paused)/i.test(status));
