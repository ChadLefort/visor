import { resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

import { demoHome } from '../src/demo/desktop-home';
import type { DesktopWindowSetup } from '../src/desktop/host';
import { sharedProfilePaths } from '../src/server/database/profile-paths';
import { forgetEnvironmentCopy, keychain } from '../src/server/local-backend/environment-copy';
import { ensureBackend, readBackendEnvironment } from '../src/server/local-backend/launch';
import {
  resolveOwnerAccount,
  resolveOwnerHome,
} from '../src/server/local-backend/owner-environment';
import { appBundle, bundleEnvironment } from '../src/server/runtime/app-bundle';
import { type DesktopBackendClient, startDesktopClient } from './client';
import { launchEnvironment } from './environment';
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
// Once the login shell, read behind the backend, has answered and the copy is kept.
let environmentSettled: Promise<void> = Promise.resolve();

/**
 * The backend's environment, only when no backend is running already: the copy the last launch
 * kept, with the login shell read behind it, or the login shell itself, which can take a second or
 * two and then runs while the window opens rather than in the backend's first process.
 */
const readEnvironment = async (running: boolean) => {
  // Without --no-env-file the start is refused below, so there's nothing to read it for.
  if (running || !process.execArgv.includes('--no-env-file')) return undefined;

  const [account, demo] = await Promise.all([resolveOwnerAccount(), demoHome()]);

  const launch = launchEnvironment({
    // A demo's throwaway profile leaves the owner's Keychain alone.
    store: demo ? undefined : keychain(),
    home: account.home,
    values: bundleEnvironment(appBundle(resourcesPath)),
    readShell: () => readBackendEnvironment({ resourcesPath }, async () => account),
    onCopy: () => clock.mark('environment from the last launch'),
    onShell: (ms) => {
      clock.loginShell(ms);
      clock.mark('login shell');
    },
  });

  environmentSettled = launch.settled.then(clock.environment, () => {});

  return launch.environment;
};

// A restart reads the login shell again: without a copy the next launch waits for it.
const forgetOnRestart = (application: DesktopBackendClient): DesktopBackendClient => ({
  ...application,
  stopBackend: async (restart) => {
    await application.stopBackend();

    if (restart) {
      await environmentSettled;
      await forgetEnvironmentCopy();
    }
  },
});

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

  return forgetOnRestart(application);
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
    // Once the login shell read behind the backend has answered too, so the line says how it went.
    void environmentSettled
      .then(() => application.reportLaunch?.(clock.timing()))
      .catch(() => {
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
