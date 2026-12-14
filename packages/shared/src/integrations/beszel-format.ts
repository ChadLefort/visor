import { amount, BYTE_UNITS, formatBytes, unitFor } from '../bytes';
import { DISK_FULL_PERCENT, DISK_WARN_PERCENT } from './beszel-system';
import type { ContainerHealth, ServerSystem } from './beszel-system';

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
