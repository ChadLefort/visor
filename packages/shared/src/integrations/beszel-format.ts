import { amount, BYTE_UNITS, formatBytes, unitFor } from '../bytes';
import { DISK_FULL_PERCENT, DISK_WARN_PERCENT } from './beszel-system';
import type { ServerSystem } from './beszel-system';

export const formatUsage = ({ used, total }: { used: number; total: number }) => {
  const unit = unitFor(total);
  const size = 1024 ** unit;

  return `${amount(used / size)} of ${amount(total / size)} ${BYTE_UNITS[unit]}`;
};

export const formatRate = (bytes: number) => `${formatBytes(bytes)}/s`;

export const formatUptime = (seconds: number) => {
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

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

// oxlint-disable-next-line visor/comments -- the Android generator emits these as JVM tests
/** The Android frame's tests read these too, through `apps/frame/android/tools/generate.ts`. */
export const BESZEL_FORMAT_CASES = {
  usage: [
    { used: 11.5 * GIB, total: 16 * GIB, text: '11.5 of 16 GB' },
    { used: 205.4 * GIB, total: 254 * GIB, text: '205 of 254 GB' },
    { used: 900 * GIB, total: 1900 * GIB, text: '0.9 of 1.9 TB' },
    { used: 0.3 * GIB, total: 0.42 * GIB, text: '307 of 430 MB' },
  ],
  bytes: [
    { bytes: 1000, text: '1 KB' },
    { bytes: 0, text: '0 B' },
  ],
  rate: [
    { bytes: 1.4 * MIB, text: '1.4 MB/s' },
    { bytes: 380_000, text: '371 KB/s' },
  ],
  niceRate: [
    { bytes: 1.4 * MIB, text: '2 MB/s' },
    { bytes: 3.1 * MIB, text: '4 MB/s' },
    { bytes: 610_000, text: '800 KB/s' },
    { bytes: 0, text: '1 B/s' },
  ],
  uptime: [
    { seconds: 41 * 86_400 + 5, text: 'Up 41 days' },
    { seconds: 86_400, text: 'Up 1 day' },
    { seconds: 2 * 3600, text: 'Up 2 hours' },
    { seconds: 30, text: 'Up 1 minute' },
  ],
  tone: [
    { percent: 79.9, tone: 'normal' },
    { percent: 80, tone: 'warning' },
    { percent: 89.9, tone: 'warning' },
    { percent: 90, tone: 'danger' },
  ],
} as const;
