import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import { bankedLabel, limitResetText, usageStaleLabel } from '@visor/shared/models/usage-labels';

// Codex reports separate windows for its extra models, which only show on request.
const isCodexModelLimit = (result: ProviderResult, limit: UsageLimit) =>
  result.family === 'openai-codex' && limit.kind === 'model';

export const getVisibleUsageLimits = (result: ProviderResult, showMore: boolean): UsageLimit[] => {
  if (result.status !== 'success' || showMore) return result.limits;

  return result.limits.filter((limit) => !isCodexModelLimit(result, limit));
};

export const hasHiddenUsageLimits = (results: ProviderResult[]): boolean =>
  results.some((result) => result.limits.some((limit) => isCodexModelLimit(result, limit)));

export const resetLabel = (limit: UsageLimit, now = new Date()) =>
  limitResetText({ kind: limit.kind, resetLabel: limit.resetAt }, now) ?? '';

type UsageNote = {
  stale: boolean;
  text: string;
};

const usageNote = (result: ProviderResult): UsageNote | undefined => {
  const detail = result.status === 'success' ? result.detail : undefined;
  const banked = result.status === 'success' ? result.banked : undefined;

  if (banked) return { stale: false, text: bankedLabel(banked) };

  return detail &&
    result.limits.length > 0 &&
    !result.limits.some((limit) => limit.label === detail)
    ? { stale: false, text: detail }
    : undefined;
};

/** The lines under a provider's windows: that its limits are stale, then any other note. */
export const usageNotes = (result: ProviderResult, now = Date.now()): UsageNote[] => {
  const note = usageNote(result);

  const stale =
    result.staleObservedAt === undefined
      ? []
      : [{ stale: true, text: usageStaleLabel(result.staleObservedAt, now) }];

  return note ? [...stale, note] : stale;
};

/** A provider's highest reading among the windows shown, which runs out first; -1 without one. */
export const usagePeak = (result: ProviderResult) =>
  Math.max(
    -1,
    ...(result.status === 'success' ? getVisibleUsageLimits(result, false) : []).map(
      (limit) => limit.percentage ?? -1,
    ),
  );
