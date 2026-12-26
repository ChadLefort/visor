import type { SetupClient } from './client';

export const setupFixture = (given: Partial<SetupClient> = {}): SetupClient => ({
  neverStarted: () => false,
  start: async () => false,
  gitName: async () => undefined,
  repositoryHere: async () => undefined,
  overSsh: false,
  hasApp: true,
  needsPassword: false,
  font: undefined,
  ...given,
});
