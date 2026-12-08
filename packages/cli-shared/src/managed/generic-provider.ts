import { join } from 'node:path';

import { localOrigin } from './provider';
import type { ManagedProvider } from './provider';

// Astro 7 daemonizes `astro dev` when it detects an AI agent; ASTRO_DEV_BACKGROUND is the flag its own
// child uses to stay in front.
export const ASTRO_DEV_ENV = { ASTRO_TELEMETRY_DISABLED: '1', ASTRO_DEV_BACKGROUND: '1' };

export const genericProvider: ManagedProvider = {
  name: 'generic',
  container: 'devcontainer',
  services: [{ id: 'astro-site', kind: 'client', dependencies: [], setupFiles: [] }],
  launches: (workspace, endpoints) =>
    endpoints.map(({ service, port, origin }) => ({
      service,
      command: join(workspace, 'node_modules/.bin/astro'),
      args: [
        'dev',
        '--host',
        origin === localOrigin(port) ? '127.0.0.1' : '0.0.0.0',
        '--port',
        String(port),
      ],
      env: { ...ASTRO_DEV_ENV },
    })),
};
