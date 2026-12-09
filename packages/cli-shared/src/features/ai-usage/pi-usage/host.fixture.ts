import { mock } from 'bun:test';

import type { UsageHost } from './host';

// oxlint-disable-next-line visor/comments -- the real Pi host reads live sign-ins
/**
 * Stands Pi's usage host in for the modules a test imports after this, answering with what
 * `answers` returns at each call. Pi's own host would read the real sign-ins and providers.
 */
export const mockUsageHost = async (answers: () => Partial<UsageHost> = () => ({})) => {
  const host = (): UsageHost => ({
    query: async () => null,
    signedIn: () => [],
    anthropicToken: async () => null,
    close: async () => undefined,
    ...answers(),
  });

  await mock.module('@visor/cli-shared/features/ai-usage/pi-usage/host', () => ({
    usageHost: async () => host(),
    closeUsageHost: async () => undefined,
  }));
};
