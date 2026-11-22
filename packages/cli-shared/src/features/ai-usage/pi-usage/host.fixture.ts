import type { UsageHost } from './host';

/** Pi's usage session with no sign-ins, or the answers a test gives it, never starting Pi. */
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
