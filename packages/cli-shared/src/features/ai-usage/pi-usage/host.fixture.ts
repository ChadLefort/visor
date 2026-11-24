import type { UsageHost } from './host';

export const fakeUsageHost = (answers: Partial<UsageHost> = {}) => {
  const host: UsageHost = {
    query: async () => null,
    signedIn: () => [],
    anthropicToken: async () => null,
    close: async () => undefined,
    ...answers,
  };

  return async () => host;
};
