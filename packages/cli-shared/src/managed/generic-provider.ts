import { join } from 'node:path';

import type { ManagedProvider } from './provider';

// Astro 7 daemonizes `astro dev` when it detects an AI agent; ASTRO_DEV_BACKGROUND is the flag its own
// child uses to stay in front.
export const ASTRO_DEV_ENV = { ASTRO_TELEMETRY_DISABLED: '1', ASTRO_DEV_BACKGROUND: '1' };

/**
 * The provider for every repository no other provider claims, which any visor can hand runVisor as
 * `providers.generic`: an Astro dev server, run from the worktree's own install.
 */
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
        origin === `http://127.0.0.1:${port}` ? '127.0.0.1' : '0.0.0.0',
        '--port',
        String(port),
      ],
      env: { ...ASTRO_DEV_ENV },
    })),
};
