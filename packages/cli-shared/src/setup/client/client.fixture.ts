import type { SetupClient } from './client';

export const setupFixture = (given: Partial<SetupClient> = {}): SetupClient => ({
  neverStarted: () => false,
  start: async () => false,
  gitName: async () => undefined,
  repositoryHere: async () => undefined,
  hasApp: true,
  needsPassword: false,
  ...given,
});
