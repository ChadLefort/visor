import {
  isOwnUsageFamily,
  providerUsageFamily,
  type ProviderUsageSnapshot,
  ProviderUsageSnapshotSchema,
  usageAccountLabel,
} from '@visor/shared/models/provider-usage';

import type { AiUsageConfig } from '../../types/common';
import { readDurableCli } from '../../utils/durable-cli';
import type { ProviderResult } from './types';

// What Visor shows of an account, as the TUI shows it. Claude Code's login counts against
// Anthropic's limits, so it reads as Anthropic's family.
const resultOf = ({ providerId, account }: ProviderUsageSnapshot): ProviderResult[] => {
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
      ...(account.errorCode === 'SIGN_IN_REQUIRED' ? { signInRequired: true } : {}),
      ...(account.accountName ? { accountName: account.accountName } : {}),
    },
  ];
};

const snapshotsOf = (stdout: string) => {
  try {
    const value: unknown = JSON.parse(stdout);

    if (!Array.isArray(value)) return undefined;

    const snapshots = value.map((item) => ProviderUsageSnapshotSchema.safeParse(item));

    return snapshots.every((item) => item.success)
      ? snapshots.flatMap((item) => (item.success ? [item.data] : []))
      : undefined;
  } catch {
    // Anything but one line of JSON is not Visor's usage.
    return undefined;
  }
};

/**
 * Every account the running Visor reads, as its Usage page shows them, through
 * `visor durable usage`; undefined when Visor isn't installed or running, which leaves the TUI to
 * read the accounts itself. An account switched off in config.json stays off.
 */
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
    ?.filter(({ family }) => !(family && isOwnUsageFamily(family) && toggles[family] === false))
    .flatMap(resultOf);
};
