import {
  PROVIDER_USAGE_LABELS,
  PROVIDER_USAGE_MAX_LIMITS,
  type ProviderUsageAccount,
  usageResetLabel,
  usageShare,
  usageText,
} from '@visor/shared/models/provider-usage';
import type { AntigravityQuotaSnapshot } from 'pi-antigravity-acp-provider/src/acp/usage-quota.ts';

// Antigravity names its groups "Gemini Models" and "Claude and GPT models".
const groupName = (group: string) => group.replace(/\s+models$/i, '');

const WINDOWS: Record<string, { label: string; minutes: number }> = {
  '5h': { label: '5-hour', minutes: 300 },
  weekly: { label: 'Weekly', minutes: 10_080 },
};

// A group is named for the models that share it, like "Gemini Flash" or "Claude and GPT".
const coveredBy = (group: string) =>
  group
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && word !== 'and');

type AntigravityLimit = {
  group: string;
  window: string;
  windowMinutes?: number;
  used: number;
  resetsAt?: Date;
};

const antigravityLimits = ({ groups }: AntigravityQuotaSnapshot): AntigravityLimit[] =>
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
      covers: coveredBy(group),
      ...(windowMinutes ? { windowMinutes } : {}),
      percentage: usageShare(used),
      percentageMeaning: 'used' as const,
      resetLabel: resetsAt ? usageResetLabel(resetsAt) : null,
      resetAt: resetsAt ? resetsAt.toISOString() : null,
    })),
});
