import type { DesktopApplication } from './host';

export const applicationFixture = (
  overrides: Partial<DesktopApplication> = {},
): DesktopApplication => ({
  origin: 'http://127.0.0.1:3141',
  claimSession: async () => ({ claim: 'fixture' }),
  rejectNewRequests: () => {},
  close: async () => {},
  stopBackend: async () => {},
  reportLaunch: async () => {},
  paneHost: async () => undefined,
  paneSeen: async () => {},
  followInstances: () => {},
  ...overrides,
});
