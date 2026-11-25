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
const WINDOWS: Record<string, { label: string; windowMinutes: number }> = {
  '5h': { label: '5-hour limit', windowMinutes: 300 },
  weekly: { label: 'Weekly limit', windowMinutes: 10_080 },
};

const limitOf = (
  group: string,
  {
    window,
    remainingFraction,
    resetTime,
  }: AntigravityQuotaSnapshot['groups'][number]['buckets'][number],
) => {
  if (!Number.isFinite(remainingFraction)) return [];

  const known = WINDOWS[window];
  const reset = resetTime ? new Date(resetTime) : undefined;
  const resets = reset && !Number.isNaN(reset.getTime()) ? reset : undefined;

  return [
    {
      label: usageText(`${groupName(group)} ${known?.label ?? window}`),
      kind: 'window' as const,
      ...(known ? { windowMinutes: known.windowMinutes } : {}),
      percentage: usageShare((1 - Math.min(1, Math.max(0, remainingFraction))) * 100),
      percentageMeaning: 'used' as const,
      resetLabel: resets ? usageResetLabel(resets) : null,
      resetAt: resets ? resets.toISOString() : null,
    },
  ];
};

/** Antigravity's quota groups as the limits an account shows, each group's windows by their share used. */
export const quotaAccount = (
  { groups }: AntigravityQuotaSnapshot,
  now: Date,
): ProviderUsageAccount => ({
  label: PROVIDER_USAGE_LABELS['antigravity-acp'],
  credentialSource: 'unknown',
  status: 'success',
  observedAt: now.toISOString(),
  cacheAgeMs: 0,
  stale: false,
  limits: groups
    .flatMap(({ displayName, buckets }) =>
      buckets.flatMap((bucket) => limitOf(displayName, bucket)),
    )
    .slice(0, PROVIDER_USAGE_MAX_LIMITS),
});
