import { dirname, join, resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { demoHome } from '../src/demo/desktop-home';
import { readKeepEnvironment } from '../src/desktop/environment-setting';
import { sharedProfilePaths } from '../src/server/database/profile-paths';
import { keychain } from '../src/server/local-backend/environment-copy';
import {
  ensureBackend,
  readBackendEnvironment,
  spawnDaemon,
} from '../src/server/local-backend/launch';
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

void root.catch(() => {});

const resourcesPath = desktopResourcesPath(import.meta.dir);

let runtimeChecked: Promise<void> | undefined;

const checkRuntime = () => {
  if (!runtimeChecked) {
    runtimeChecked = verifyBundledRuntime(resourcesPath).then(() => clock.mark('runtime check'));
    void runtimeChecked.catch(() => {});
  }

  return runtimeChecked;
};

const store = launcherStore(
  async () => Boolean(await demoHome()) || !(await readKeepEnvironment(await root)),
  keychain,
);

let environmentSettled: Promise<LaunchEnvironment | undefined> = Promise.resolve(undefined);

/**
 * The backend's environment, only when no backend is running already: the copy the last launch
 * kept, with the login shell read behind it, or the login shell itself, which can take a second or
 * two and then runs while the window opens rather than in the backend's first process. Without a
 * copy the window has nothing to wait for, so it's told it can open.
 */
const readEnvironment = async (launching: () => void) => {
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

const startApplication = async (
  setup: Awaited<ReturnType<typeof prepareDesktopWindow>>,
  launching: () => void,
) => {
  if (!process.execArgv.includes('--no-env-file')) {
    throw new Error('Native entry requires --no-env-file.');
  }

  if (setup.running) launching();

  const environment = setup.running ? undefined : readEnvironment(launching);

  void environment?.catch(() => {});

  if (!setup.backend) await checkRuntime();

  const backendBinary = join(dirname(process.execPath), DESKTOP_RUNTIME.helpers.backend);

  const daemonPath = (await Bun.file(backendBinary).exists())
    ? backendBinary
    : resolve(resourcesPath, DESKTOP_RUNTIME.daemon);

  const application = await startDesktopClient(
    {
      resourcesPath,
      root: await root,
      daemonPath,
    },
    async (options) =>
      ensureBackend(options, {
        running: setup.backend,
        spawn: async (input) => {
          await checkRuntime();

          return spawnDaemon({
            environment: environment ?? readEnvironment(launching),
            ...(await backendKeeper()),
          })(input);
        },
        onSpawned: () => {
          clock.mark('backend spawned');
          launching();
        },
      }),
  );

  clock.mark('backend seen');

  if (application.origin !== setup.origin) {
    await application.close();
    throw new Error('The backend answered at another address than the window opened for.');
  }

  return forgetOnStop(application, store.forget, () => environmentSettled);
};

// oxlint-disable-next-line visor/comments -- Electrobun dom-ready never fires if the webview fails to load
// Warm launches defer hashing the bundled runtime until the page loads, with this ceiling
// in case the web view never finishes loading.
const WARM_RUNTIME_CHECK_FALLBACK_MS = 10_000;

const { promise: pageLoaded, resolve: markPageLoaded } = Promise.withResolvers<void>();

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
    markPageLoaded();
    void environmentSettled
      .then(() => application.reportLaunch(clock.timing()))
      .catch(() => {
        console.error('Visor could not hand its launch times to the backend.');
      });
  },
  onStarted: (lifecycle) => {
    void Promise.race([pageLoaded, Bun.sleep(WARM_RUNTIME_CHECK_FALLBACK_MS)])
      .then(() => checkRuntime())
      .catch(async (error: unknown) => {
        console.error('Visor could not start:', error instanceof Error ? error.message : error);
        await lifecycle.shutdown().catch(() => {});

        const { reportDesktopStartupFailure } = await import('./electrobun-host');

        await reportDesktopStartupFailure({
          message: 'Visor could not start.',
          detail: 'Application files failed verification. Reinstall Visor and try again.',
        });
      });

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
