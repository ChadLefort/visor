import type { UsageClient } from './client';
import type { ProviderResult } from './types';

export const usageFixture = (read: () => ProviderResult[]): UsageClient => ({
  visor: async () => read(),
  signedIn: async () => [],
  providers: () => [],
});
