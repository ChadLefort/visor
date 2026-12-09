import type { CliColors } from '@visor/cli-shared/theme/colors';
import { nearUsageLimit, USAGE_LEVELS, usageResetLabel } from '@visor/shared/models/provider-usage';

export const getUsageColor = (hex: CliColors, pct: number | null): string => {
  if (pct === null) return hex.muted;

  if (nearUsageLimit(pct)) return hex.error;

  if (pct > USAGE_LEVELS.warn) return hex.warn;

  return hex.success;
};

export const usageWindowLabel = (minutes: number) => {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}-minute limit`;

  if (minutes < 1440) return `${Math.round(minutes / 60)}-hour limit`;

  if (minutes === 1440) return 'Daily limit';

  if (minutes === 10_080) return 'Weekly limit';

  // Calendar months run 28 to 31 days.
  if (minutes >= 40_320 && minutes <= 44_640) return 'Monthly limit';

  return `${Math.round(minutes / 1440)}-day limit`;
};

export const resetOf = (raw: string | number | null | undefined) => {
  const date = raw === null || raw === undefined ? undefined : new Date(raw);

  return date && !Number.isNaN(date.getTime())
    ? { resetLabel: usageResetLabel(date), resetAt: date.toISOString() }
    : { resetLabel: null, resetAt: null };
};
