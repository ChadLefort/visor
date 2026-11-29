import type { AiUsageConfig } from '@visor/cli-shared/types/common';
import { readDurableCli } from '@visor/cli-shared/utils/durable-cli';
import {
  isAppUsageFamily,
  providerUsageFamily,
  type ProviderUsageSnapshot,
  ProviderUsageSnapshotSchema,
  usageAccountLabel,
} from '@visor/shared/models/provider-usage';
import * as z from 'zod/mini';

import { switchedOff } from './providers';
import type { ProviderResult } from './types';

// The TUI lists Claude Code's login under Anthropic.
const resultOf = ({ providerId, account, state }: ProviderUsageSnapshot): ProviderResult[] => {
  const family = providerId ? providerUsageFamily(providerId) : null;

  if (!providerId || !family || !account) return [];

  return [
    {
      id: family === 'claude-code' ? 'anthropic-claude-code' : providerId,
      family: family === 'claude-code' ? 'anthropic' : family,
      name: usageAccountLabel(providerId),
      status: account.status,
      limits: account.limits.map(
        ({ label, kind, model, windowMinutes, percentage, resetLabel, resetAt, amount }) => ({
          label,
          kind,
          ...(model ? { model } : {}),
          ...(windowMinutes ? { windowMinutes } : {}),
          percentage,
          resetAt: resetLabel,
          ...(resetAt ? { resetTime: Date.parse(resetAt) } : {}),
          ...(amount ? { amount } : {}),
        }),
      ),
      ...(account.readings ? { readings: account.readings } : {}),
      ...(account.banked ? { banked: account.banked } : {}),
      ...(account.errorReason ? { errorReason: account.errorReason } : {}),
      // A re-check in flight marks the account stale until it lands; only a failed one counts.
      ...(account.stale && state !== 'loading' ? { staleObservedAt: account.observedAt } : {}),
      ...(account.errorCode === 'SIGN_IN_REQUIRED' ? { signInRequired: true } : {}),
      ...(account.accountName ? { accountName: account.accountName } : {}),
    },
  ];
};

const SnapshotsSchema = z.array(ProviderUsageSnapshotSchema);

const snapshotsOf = (stdout: string) => {
  try {
    const parsed = SnapshotsSchema.safeParse(JSON.parse(stdout));

    return parsed.success ? parsed.data : undefined;
  } catch {
    // Anything but one line of JSON is not Visor's usage.
    return undefined;
  }
};

/** The running Visor's accounts, or undefined without one, which leaves the TUI to read its own. */
export const readVisorUsage = async (
  toggles: AiUsageConfig,
  read = readDurableCli,
): Promise<ProviderResult[] | undefined> => {
  let stdout: string;

  try {
    stdout = await read(['usage']);
  } catch {
    // Visor isn't installed or running, or is older than this command.
    return undefined;
  }

  return snapshotsOf(stdout)
    ?.filter(({ family }) => !(family && !isAppUsageFamily(family) && switchedOff(family, toggles)))
    .flatMap(resultOf);
};
