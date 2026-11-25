import {
  PROVIDER_USAGE_LABELS,
  PROVIDER_USAGE_MAX_LIMITS,
  type ProviderUsageAccount,
  usageResetLabel,
  usageShare,
  usageText,
} from '@visor/shared/models/provider-usage';
import type { AntigravityQuotaSnapshot } from 'pi-antigravity-acp-provider/src/acp/usage-quota.ts';

// Antigravity calls its groups "Gemini Models" and "Claude and GPT models". Every label already
// names a limit on models, so the word only takes room a phone doesn't have.
const groupName = (group: string) => group.replace(/\s+models$/i, '');

// The windows Antigravity names, as the other accounts label theirs.
const WINDOWS: Record<string, { label: string; minutes: number }> = {
  '5h': { label: '5-hour', minutes: 300 },
  weekly: { label: 'Weekly', minutes: 10_080 },
};

/** One of Antigravity's limits: a group of models and one window it counts over. */
export type AntigravityLimit = {
  group: string;
  window: string;
  /** Known only for the windows Antigravity names, the 5-hour and the weekly ones. */
  windowMinutes?: number;
  /** How much of it is used, from 0 to 100. */
  used: number;
  resetsAt?: Date;
};

/** Antigravity's quota as its limits, each group's windows by their share used. */
export const antigravityLimits = ({ groups }: AntigravityQuotaSnapshot): AntigravityLimit[] =>
  groups.flatMap(({ displayName, buckets }) =>
    buckets.flatMap(({ window, remainingFraction, resetTime }) => {
      if (!Number.isFinite(remainingFraction)) return [];

      const known = WINDOWS[window];
      const reset = resetTime ? new Date(resetTime) : undefined;

      return [
        {
          group: groupName(displayName),
          window: known?.label ?? window,
          ...(known ? { windowMinutes: known.minutes } : {}),
          used: (1 - Math.min(1, Math.max(0, remainingFraction))) * 100,
          ...(reset && !Number.isNaN(reset.getTime()) ? { resetsAt: reset } : {}),
        },
      ];
    }),
  );

/** Antigravity's limits as the account Visor's usage views show. */
export const quotaAccount = (
  snapshot: AntigravityQuotaSnapshot,
  now: Date,
): ProviderUsageAccount => ({
  label: PROVIDER_USAGE_LABELS.antigravity,
  credentialSource: 'unknown',
  status: 'success',
  observedAt: now.toISOString(),
  cacheAgeMs: 0,
  stale: false,
  limits: antigravityLimits(snapshot)
    .slice(0, PROVIDER_USAGE_MAX_LIMITS)
    .map(({ group, window, windowMinutes, used, resetsAt }) => ({
      label: usageText(`${group} ${window}${windowMinutes ? ' limit' : ''}`),
      kind: 'window' as const,
      ...(windowMinutes ? { windowMinutes } : {}),
      percentage: usageShare(used),
      percentageMeaning: 'used' as const,
      resetLabel: resetsAt ? usageResetLabel(resetsAt) : null,
      resetAt: resetsAt ? resetsAt.toISOString() : null,
    })),
});
