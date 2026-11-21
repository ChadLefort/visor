import { resolve } from 'node:path';

import {
  attachDesktopHost,
  type DesktopApplication,
  type DesktopHost,
  type DesktopWindowSetup,
} from '../src/desktop/host';
import type { createDesktopLifecycle } from '../src/desktop/lifecycle';

export const desktopResourcesPath = (entryDirectory: string) => resolve(entryDirectory, '..');

export type StartupFailure = { message: string; detail: string };

type NativeStartup = {
  createElectrobunHost: () => DesktopHost;
  reportDesktopStartupFailure: (failure: StartupFailure) => Promise<void>;
};

type StartupDependencies<Setup extends DesktopWindowSetup> = {
  /** What the window needs, from the profile's own files: quick, so the window opens at once. */
  prepareWindow: () => Promise<Setup>;
  /**
   * Everything else: the runtime check and the backend, which start before the window and finish
   * behind it. Building the window blocks this thread, so it waits until `launching` is called,
   * once the backend's process is spawned or there's no reason to wait for it.
   */
  startApplication: (setup: Setup, launching: () => void) => Promise<DesktopApplication>;
  loadNative: () => Promise<NativeStartup>;
  onStarted: (lifecycle: ReturnType<typeof createDesktopLifecycle>) => void;
  /** When the window's setup is read, its native code loaded, and the window is up. */
  onWindowSetup?: () => void;
  onNativeLoaded?: () => void;
  onWindow?: () => void;
  /** When the window has drawn its launch page, and has loaded the app's page. */
  onLaunchShown?: () => void;
  onPageLoaded?: (application: DesktopApplication) => void;
};

const FAILURE: StartupFailure = {
  message: 'Visor could not start.',
  detail:
    'The private profile may already be in use or unavailable, the local port may be occupied, or application files may be missing. Quit, close the other Visor instance or resolve the port conflict without stopping unrelated services, then try again. Reinstall Visor if application files are missing.',
};

// The most the window waits for the backend's spawn, which normally goes out well within this.
const WINDOW_HOLD_MS = 300;

/**
 * The backend starts first and the window opens on its launch page behind it. Building the window
 * blocks this thread for most of a second, so the window waits until the backend's process is out,
 * and the backend starts while the window is built rather than after.
 */
const openWindow = async <Setup extends DesktopWindowSetup>(
  dependencies: StartupDependencies<Setup>,
  native: Promise<NativeStartup>,
  launch: {
    setup: Setup;
    application: Promise<DesktopApplication>;
    launched: Promise<void>;
  },
) => {
  const { setup, application, launched } = launch;

  // An application that settles first, as one that failed, has no spawn to wait for.
  await Promise.race([launched, application.then(), Bun.sleep(WINDOW_HOLD_MS)]).catch(() => {});

  const host = (await native).createElectrobunHost();

  const { lifecycle } = attachDesktopHost(
    {
      setup,
      application,
      shown: dependencies.onLaunchShown,
      loaded: dependencies.onPageLoaded,
    },
    host,
  );

  dependencies.onWindow?.();

  return lifecycle;
};

export const startDesktop = async <Setup extends DesktopWindowSetup>(
  dependencies: StartupDependencies<Setup>,
) => {
  let application: Promise<DesktopApplication> | undefined;
  // The window's native side loads while its setup is read.
  const loadingNative = dependencies.loadNative();

  // A failed load is retried below, for the dialog; this only keeps it from going unhandled.
  void loadingNative.then(() => dependencies.onNativeLoaded?.()).catch(() => {});

  try {
    const setup = await dependencies.prepareWindow();

    dependencies.onWindowSetup?.();

    const { promise: launched, resolve: launching } = Promise.withResolvers<void>();

    application = dependencies.startApplication(setup, launching);
    // The window only waits on it; a failure is reported below.
    void application.catch(() => {});

    const lifecycle = await openWindow(dependencies, loadingNative, {
      setup,
      application,
      launched,
    });

    await application;
    dependencies.onStarted(lifecycle);

    return true;
  } catch (error) {
    // The dialog only says Visor couldn't start; the reason goes to stderr, or the journal on Linux.
    console.error('Visor could not start:', error instanceof Error ? error.message : error);

    try {
      // One that still starts once the window failed is detached as it answers, as a quit would.
      void application
        ?.then(async (started) => {
          started.rejectNewRequests();
          await started.close();
        })
        .catch(() => {});

      const native = await loadingNative.catch(() => dependencies.loadNative());

      await native.reportDesktopStartupFailure(FAILURE);
    } catch {
      console.error('Visor could not start or display its native error dialog.');
    }

    return false;
  }
};
