import { resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

import { demoHome } from '../src/demo/desktop-home';
import type { DesktopWindowSetup } from '../src/desktop/host';
import { sharedProfilePaths } from '../src/server/database/profile-paths';
import { ensureBackend, readBackendEnvironment } from '../src/server/local-backend/launch';
import { resolveOwnerHome } from '../src/server/local-backend/owner-environment';
import { startDesktopClient } from './client';
import { createLaunchClock } from './launch-clock';
import { verifyBundledRuntime } from './runtime-integrity';
import { desktopResourcesPath, startDesktop } from './startup';
import { prepareDesktopWindow } from './window-setup';

const clock = createLaunchClock();

clock.mark('app code');

const root = (async () =>
  sharedProfilePaths((await demoHome()) ?? (await resolveOwnerHome())).root)();

// Awaited by both steps; a failure is reported through them.
void root.catch(() => {});

const resourcesPath = desktopResourcesPath(import.meta.dir);
// Awaited when the backend starts; one that fails leaves the login shell to its first process.
let environment: Promise<NodeJS.ProcessEnv | undefined> | undefined;

/**
 * The owner's login shell, which can take most of a second, runs while the window opens rather
 * than in the backend's first process, and is only read when no backend is running already.
 */
const readEnvironment = async (running: boolean) => {
  // Without --no-env-file the start is refused below, so there's nothing to read it for.
  if (running || !process.execArgv.includes('--no-env-file')) return undefined;

  const started = performance.now();
  const read = await readBackendEnvironment({ resourcesPath });

  clock.loginShell(performance.now() - started);
  clock.mark('login shell');

  return read;
};

// The window opens first; the runtime check and the backend run behind its launch page.
const startApplication = async (setup: DesktopWindowSetup) => {
  if (!process.execArgv.includes('--no-env-file')) {
    throw new Error('Native entry requires --no-env-file.');
  }

  await verifyBundledRuntime(resourcesPath);
  clock.mark('runtime check');

  const application = await startDesktopClient(
    {
      resourcesPath,
      root: await root,
      daemonPath: resolve(resourcesPath, DESKTOP_RUNTIME.daemon),
    },
    (options) =>
      ensureBackend(options, { environment, onSpawned: () => clock.mark('backend spawned') }),
  );

  clock.mark('backend seen');

  // The window's page is bound to the address it opened with.
  if (application.origin !== setup.origin) {
    await application.close();
    throw new Error('The backend answered at another address than the window opened for.');
  }

  return application;
};

const started = await startDesktop({
  prepareWindow: async () => {
    const setup = await prepareDesktopWindow(await root);

    // Read beside the window opening, once it's known that no backend is running.
    environment = readEnvironment(setup.running);
    void environment.catch(() => {});

    return setup;
  },
  startApplication,
  loadNative: () => import('./electrobun-host'),
  onWindowSetup: () => clock.mark('window setup'),
  onNativeLoaded: () => clock.mark('native code'),
  onWindow: () => clock.mark('window'),
  onLaunchShown: () => clock.mark('first frame'),
  onPageLoaded: (application) => {
    clock.mark('page loaded');
    void application.reportLaunch?.(clock.timing()).catch(() => {
      console.error('Visor could not hand its launch times to the backend.');
    });
  },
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
