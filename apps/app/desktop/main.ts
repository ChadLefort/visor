import { dirname, join, resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

import { demoHome } from '../src/demo/desktop-home';
import { readKeepEnvironment } from '../src/desktop/environment-setting';
import { sharedProfilePaths } from '../src/server/database/profile-paths';
import { keychain } from '../src/server/local-backend/environment-copy';
import { ensureBackend, readBackendEnvironment } from '../src/server/local-backend/launch';
import {
  resolveOwnerAccount,
  resolveOwnerHome,
} from '../src/server/local-backend/owner-environment';
import { appBundle, bundleEnvironment } from '../src/server/runtime/app-bundle';
import type { LaunchEnvironment } from '../src/server/runtime/launch-timing';
import { startDesktopClient } from './client';
import { forgetOnStop, launchEnvironment, launcherStore } from './environment';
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

// Checked while the window's setup is read, since the backend's spawn waits on it.
const runtimeChecked = verifyBundledRuntime(resourcesPath).then(() => clock.mark('runtime check'));

// Awaited before the backend starts; a failure is reported there.
void runtimeChecked.catch(() => {});

// No Keychain for a demo's throwaway profile, or when the owner turned the copy off in Settings.
const store = launcherStore(
  async () => Boolean(await demoHome()) || !(await readKeepEnvironment(await root)),
  keychain,
);

// Once the login shell, read behind the backend, has answered and the copy is kept: how it went.
let environmentSettled: Promise<LaunchEnvironment | undefined> = Promise.resolve(undefined);

/**
 * The backend's environment, only when no backend is running already: the copy the last launch
 * kept, with the login shell read behind it, or the login shell itself, which can take a second or
 * two and then runs while the window opens rather than in the backend's first process. Without a
 * copy the window has nothing to wait for, so it's told it can open.
 */
const readEnvironment = async (running: boolean, launching: () => void) => {
  // Without --no-env-file the start is refused below, so there's nothing to read it for.
  if (running || !process.execArgv.includes('--no-env-file')) return undefined;

  const account = await resolveOwnerAccount();

  const launch = launchEnvironment({
    store: await store.get(),
    home: account.home,
    values: bundleEnvironment(appBundle(resourcesPath)),
    readShell: () => readBackendEnvironment({ resourcesPath }, async () => account),
    onCopy: () => clock.mark('environment from the last launch'),
    onNoCopy: launching,
    onShell: (ms) => {
      clock.loginShell(ms);
      clock.mark('login shell');
    },
  });

  environmentSettled = launch.settled.then(
    (settled) => {
      clock.environment(settled);

      return settled;
    },
    () => undefined,
  );

  return launch.environment;
};

// On a Mac the app's launcher keeps the backend, so it keeps Visor's permissions after the window
// quits. A build without one, as from a checkout, spawns it as before.
const backendKeeper = async () => {
  const keeper = join(dirname(process.execPath), 'launcher');

  return process.platform === 'darwin' && (await Bun.file(keeper).exists()) ? { keeper } : {};
};

// The backend starts before the window is built, which holds until its process is spawned, or
// opens at once when one is running already; the rest runs behind the window's launch page.
const startApplication = async (
  setup: Awaited<ReturnType<typeof prepareDesktopWindow>>,
  launching: () => void,
) => {
  if (setup.running) launching();

  // Awaited when the backend spawns; one that fails leaves the login shell to its first process.
  const environment = readEnvironment(setup.running, launching);

  void environment.catch(() => {});

  if (!process.execArgv.includes('--no-env-file')) {
    throw new Error('Native entry requires --no-env-file.');
  }

  await runtimeChecked;

  const application = await startDesktopClient(
    {
      resourcesPath,
      root: await root,
      daemonPath: resolve(resourcesPath, DESKTOP_RUNTIME.daemon),
    },
    async (options) =>
      ensureBackend(options, {
        environment,
        ...(await backendKeeper()),
        onSpawned: () => {
          clock.mark('backend spawned');
          launching();
        },
      }),
  );

  clock.mark('backend seen');

  // The window's page is bound to the address it opened with.
  if (application.origin !== setup.origin) {
    await application.close();
    throw new Error('The backend answered at another address than the window opened for.');
  }

  return forgetOnStop(application, store.forget, () => environmentSettled);
};

const started = await startDesktop({
  prepareWindow: async () => prepareDesktopWindow(await root),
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
