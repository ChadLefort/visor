import { type CliColors } from '@visor/cli-shared/theme/colors';

export const getUsageColor = (hex: CliColors, pct: number | null): string => {
  if (pct === null) return hex.muted;

  if (pct < 50) return hex.success;

  if (pct < 80) return hex.warn;

  return hex.error;
};

export const formatUsageWindowLabel = (
  windowSeconds?: number,
  fallbackWindowSeconds?: number,
): string => {
  const safeWindowSeconds =
    typeof windowSeconds === 'number' && windowSeconds > 0
      ? windowSeconds
      : typeof fallbackWindowSeconds === 'number' && fallbackWindowSeconds > 0
        ? fallbackWindowSeconds
        : 0;

  if (!safeWindowSeconds) return 'Limit';

  const windowHours = Math.round(safeWindowSeconds / 3600);

  if (windowHours >= 144) return 'Weekly limit';

  if (windowHours >= 24) return 'Daily limit';

  return `${windowHours}-hour limit`;
};

export const formatResetDate = (raw: string | number | null): string | null => {
  if (raw === null || raw === 'null' || raw === 'N/A' || raw === '') {
    return null;
  }

  try {
    let date: Date;

    if (typeof raw === 'number') {
      // Unix timestamp (seconds or ms)
      date = new Date(raw < 1e12 ? raw * 1000 : raw);
    } else {
      date = new Date(raw);
    }

    if (Number.isNaN(date.getTime())) return null;

    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    let hours = date.getHours();
    const ampm = hours >= 12 ? 'PM' : 'AM';

    hours = hours % 12 || 12;

    const mins = String(date.getMinutes()).padStart(2, '0');

    return `${month}-${day} ${hours}:${mins} ${ampm}`;
  } catch {
    // An invalid reset date has no time label to display.

    return null;
  }
};

export const getNextMonthStart = (): string => {
  const now = new Date();

  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
};
