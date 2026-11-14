import { resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

import { demoHome } from '../src/demo/desktop-home';
import { sharedProfilePaths } from '../src/server/database/profile-paths';
import { resolveOwnerHome } from '../src/server/local-backend/owner-environment';
import { startDesktopClient } from './client';
import { verifyBundledRuntime } from './runtime-integrity';
import { desktopResourcesPath, startDesktop } from './startup';

const started = await startDesktop({
  startApplication: async () => {
    if (!process.execArgv.includes('--no-env-file')) {
      throw new Error('Native entry requires --no-env-file.');
    }

    const resourcesPath = desktopResourcesPath(import.meta.dir);

    await verifyBundledRuntime(resourcesPath);

    const home = (await demoHome()) ?? (await resolveOwnerHome());

    return startDesktopClient({
      resourcesPath,
      root: sharedProfilePaths(home).root,
      daemonPath: resolve(resourcesPath, DESKTOP_RUNTIME.daemon),
    });
  },
  loadNative: () => import('./electrobun-host'),
  onStarted: (lifecycle) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.on(signal, () => {
        void lifecycle.shutdown().catch((error: unknown) => {
          console.error(
            'Visor shutdown failed; ownership retained:',
            error instanceof Error ? error.message : error,
          );
        });
      });
    }
  },
});

if (!started) {
  process.exitCode = 1;
}
