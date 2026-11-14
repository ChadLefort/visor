import { DISK_FULL_PERCENT, DISK_WARN_PERCENT, type ServerSystem } from './beszel-system';

// Beszel counts in binary units and names them GB and MB, so Visor does too.
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

// The largest unit that keeps the number under 1000, so 1000 bytes read as 1 KB.
const unitFor = (bytes: number) => {
  let unit = 0;

  while (unit < UNITS.length - 1 && bytes / 1024 ** unit >= 1000) unit++;

  return unit;
};

// One decimal below 100, so 11.5 GB and 9.6 GB read, and none above, so 205 GB doesn't say 205.0.
const amount = (value: number) =>
  value < 100 ? String(Math.round(value * 10) / 10) : String(Math.round(value));

/** Bytes, like `640 MB` or `1.9 TB`. */
export const formatBytes = (bytes: number) => {
  const unit = unitFor(bytes);

  return `${amount(bytes / 1024 ** unit)} ${UNITS[unit]}`;
};

/** Used of total in the total's unit, like `11.5 of 16 GB`. */
export const formatUsage = ({ used, total }: { used: number; total: number }) => {
  const unit = unitFor(total);
  const size = 1024 ** unit;

  return `${amount(used / size)} of ${amount(total / size)} ${UNITS[unit]}`;
};

/** Bytes a second, like `1.4 MB/s` or `380 KB/s`. */
export const formatRate = (bytes: number) => `${formatBytes(bytes)}/s`;

/** How long since it booted, like `Up 12 days`. */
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

/** How full a meter reads: yellow from 80%, red from 90%, as Needs you counts a full disk. */
export const meterTone = (percent: number) => {
  if (percent >= DISK_FULL_PERCENT) return 'danger';

  return percent >= DISK_WARN_PERCENT ? 'warning' : 'normal';
};

const STEPS = [1, 2, 4, 5, 8, 10, 20, 40, 50, 80, 100, 200, 400, 500, 800, 1000];

/** A round top for an axis of bytes, so its labels read like `4 MB/s` and its middle `2 MB/s`. */
export const niceBytes = (largest: number) => {
  const unit = unitFor(largest);
  const size = 1024 ** unit;
  const step = STEPS.find((candidate) => candidate * size >= largest) ?? 1024;

  return step * size;
};

const SHORT_RANGES = new Set(['1h', '12h', '24h']);

/** Times along a chart: the time of day over a day or less, the date over longer. */
export const timeLabel = (range: string) => {
  const format = SHORT_RANGES.has(range)
    ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
    : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

  return (at: number) => format.format(at);
};

/** How the system stands, in words: its uptime, or that it's down, paused or waiting. */
export const statusText = (system: ServerSystem) => {
  if (system.status === 'down') return 'Down';

  if (system.status === 'paused') return 'Paused';

  if (system.status === 'pending') return 'Waiting for its agent';

  return system.uptime === undefined ? 'Up' : formatUptime(system.uptime);
};
