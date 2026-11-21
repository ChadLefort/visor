import { type CliColors } from '@visor/cli-shared/theme/colors';

export const getUsageColor = (hex: CliColors, pct: number | null): string => {
  if (pct === null) return hex.muted;

  if (pct < 50) return hex.success;

  if (pct < 80) return hex.warn;

  return hex.error;
};

/** A rolling window's name from its length in minutes, as the app labels limits. */
export const usageWindowLabel = (minutes: number) => {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}-minute limit`;

  if (minutes < 1440) return `${Math.round(minutes / 60)}-hour limit`;

  if (minutes === 1440) return 'Daily limit';

  if (minutes === 10_080) return 'Weekly limit';

  // Calendar months run 28 to 31 days.
  if (minutes >= 40_320 && minutes <= 44_640) return 'Monthly limit';

  return `${Math.round(minutes / 1440)}-day limit`;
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
