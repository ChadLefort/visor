import {
  PROVIDER_USAGE_LABELS,
  PROVIDER_USAGE_MAX_LIMITS,
  usageResetLabel,
  usageShare,
  usageText,
} from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageErrorReason,
} from '@visor/shared/models/provider-usage';
import * as z from 'zod/mini';

const BucketSchema = z.object({
  window: z.string(),
  remaining_fraction: z.number(),
  reset_time: z.optional(z.string()),
  disabled: z.optional(z.boolean()),
});

const GroupSchema = z.object({ name: z.string(), buckets: z.array(BucketSchema) });

// oxlint-disable-next-line visor/comments
// What `agy usage --json` prints. A failed read has no `command`.
export const AgyUsageSchema = z.object({
  status: z.string(),
  command: z.optional(
    z.object({ name: z.literal('usage'), data: z.object({ groups: z.array(GroupSchema) }) }),
  ),
});

type AgyGroup = z.infer<typeof GroupSchema>;

// Antigravity names its groups "Gemini Models" and "Claude and GPT models".
const groupName = (group: string) => group.replace(/\s+models$/i, '');

const WINDOWS: Record<string, { label: string; minutes: number }> = {
  '5h': { label: '5-hour', minutes: 300 },
  weekly: { label: 'Weekly', minutes: 10_080 },
};

const coveredBy = (group: string) =>
  group
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && word !== 'and');

const limitsOf = (groups: readonly AgyGroup[]) =>
  groups.flatMap(({ name, buckets }) =>
    buckets.flatMap(
      ({ window, remaining_fraction: remaining, reset_time: resetTime, disabled }) => {
        if (disabled || !Number.isFinite(remaining)) return [];

        const known = WINDOWS[window];
        const reset = resetTime ? new Date(resetTime) : undefined;
        const resetsAt = reset && !Number.isNaN(reset.getTime()) ? reset : undefined;
        const group = groupName(name);
        const used = (1 - Math.min(1, Math.max(0, remaining))) * 100;

        return [
          {
            label: usageText(`${group} ${known?.label ?? window}${known ? ' limit' : ''}`),
            kind: 'window' as const,
            covers: coveredBy(group),
            ...(known ? { windowMinutes: known.minutes } : {}),
            percentage: usageShare(used),
            percentageMeaning: 'used' as const,
            resetLabel: resetsAt ? usageResetLabel(resetsAt) : null,
            resetAt: resetsAt ? resetsAt.toISOString() : null,
          },
        ];
      },
    ),
  );

const account = (now: Date): ProviderUsageAccount => ({
  label: PROVIDER_USAGE_LABELS.antigravity,
  credentialSource: 'unknown',
  status: 'success',
  observedAt: now.toISOString(),
  cacheAgeMs: 0,
  stale: false,
  limits: [],
});

export const quotaAccount = (groups: readonly AgyGroup[], now: Date): ProviderUsageAccount => ({
  ...account(now),
  limits: limitsOf(groups).slice(0, PROVIDER_USAGE_MAX_LIMITS),
});

export const quotaFailure = (
  errorReason: ProviderUsageErrorReason,
  now: Date,
): ProviderUsageAccount => ({
  ...account(now),
  status: 'error',
  errorCode: 'USAGE_UNAVAILABLE',
  errorReason,
});
