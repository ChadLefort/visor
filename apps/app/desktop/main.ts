import { resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { demoHome } from '../src/demo/desktop-home';
import { sharedProfilePaths } from '../src/server/database/profile-paths';
import {
  bundledKeeper,
  ensureBackend,
  readBackendEnvironment,
  spawnDaemon,
} from '../src/server/local-backend/launch';
import { resolveOwnerHome, shellProblem } from '../src/server/local-backend/owner-environment';
import { startDesktopClient } from './client';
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

let shellRead: Promise<unknown> = Promise.resolve();

const readEnvironment = (launching: () => void) => {
  launching();

  const started = performance.now();

  const environment = readBackendEnvironment({ resourcesPath }).then((read) => {
    clock.loginShell(performance.now() - started);
    clock.mark('login shell');

    return read;
  });

  shellRead = environment.catch((error: unknown) => clock.shellProblem(shellProblem(error)));

  return environment;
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

  const program = resolve(resourcesPath, DESKTOP_RUNTIME.daemonProgram);

  const daemonPath = (await Bun.file(program).exists())
    ? program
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
            ...(await bundledKeeper()),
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

  return application;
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
    void shellRead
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
