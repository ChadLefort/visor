import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';

import type { BackendClient } from './control';

export const fakeBackendClient = (overrides: Partial<BackendClient> = {}): BackendClient => ({
  origin: 'http://127.0.0.1:3141',
  instanceId: 'fixture',
  pid: process.pid,
  claimSession: async () => ({ claim: 'private', expiresAt: Date.now() + 60_000 }),
  shutdown: async () => {},
  share: async () => ({ state: 'off' as const }),
  unshare: async () => ({ state: 'off' as const }),
  sharingStatus: async () => ({ state: 'off' as const }),
  appearance: async () => DEFAULT_APPEARANCE,
  chooseTheme: async () => DEFAULT_APPEARANCE,
  instances: async () => {
    throw new Error('No instances check here.');
  },
  instanceList: async () => {
    throw new Error('No instance list here.');
  },
  signInInstance: async () => undefined,
  usage: async () => [],
  reportLaunch: async () => {},
  paneHost: async () => undefined,
  paneSeen: async () => {},
  mcpClients: async () => [],
  createMcpClient: async () => {
    throw new Error('unused');
  },
  revokeMcpClient: async () => false,
  newRelease: async () => undefined,
  ...overrides,
});
