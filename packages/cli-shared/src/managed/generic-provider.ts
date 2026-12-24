import { join } from 'node:path';

import type { ManagedService } from '@visor/shared/cli/managed-services';

import { readPackageJson } from './package-json';
import { localOrigin } from './provider';
import type { GenericProvider } from './provider';

// Astro 7 daemonizes `astro dev` when it detects an AI agent; ASTRO_DEV_BACKGROUND is the flag its own
// child uses to stay in front.
const ASTRO_DEV_ENV = { ASTRO_TELEMETRY_DISABLED: '1', ASTRO_DEV_BACKGROUND: '1' };

const ASTRO_SITE: ManagedService = {
  id: 'astro-site',
  kind: 'client',
  dependencies: [],
  setupFiles: [],
};

const usesAstro = (repository: string) => {
  const { dependencies, devDependencies } = readPackageJson(repository) ?? {};

  return Boolean(dependencies?.astro ?? devDependencies?.astro);
};

export const genericProvider: GenericProvider = {
  name: 'generic',
  services: (repository) => (usesAstro(repository) ? [ASTRO_SITE] : []),
  launches: (workspace, endpoints) =>
    endpoints.map(({ service, port, origin }) => ({
      service,
      command: join(workspace, 'node_modules/.bin/astro'),
      args: [
        'dev',
        '--host',
        origin === localOrigin(port) || process.platform === 'darwin' ? '127.0.0.1' : '0.0.0.0',
        '--port',
        String(port),
      ],
      env: { ...ASTRO_DEV_ENV },
    })),
};
