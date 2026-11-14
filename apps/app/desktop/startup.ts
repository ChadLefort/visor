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

type StartupDependencies = {
  /** What the window needs, from the profile's own files: quick, so the window opens at once. */
  prepareWindow: () => Promise<DesktopWindowSetup>;
  /** Everything else: the runtime check and the backend, which run behind the open window. */
  startApplication: (setup: DesktopWindowSetup) => Promise<DesktopApplication>;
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

/** The window opens on its launch page first, and the backend starts behind it. */
const openWindow = async (dependencies: StartupDependencies, native: Promise<NativeStartup>) => {
  const setup = await dependencies.prepareWindow();

  dependencies.onWindowSetup?.();

  const host = (await native).createElectrobunHost();

  const {
    promise: application,
    resolve: started,
    reject: failed,
  } = Promise.withResolvers<DesktopApplication>();

  // The window only waits on it; a failure is reported below.
  void application.catch(() => {});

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

  return { setup, lifecycle, started, failed };
};

export const startDesktop = async (dependencies: StartupDependencies) => {
  let application: DesktopApplication | undefined;
  let fail: ((error: unknown) => void) | undefined;
  // The window's native side loads while its setup is read.
  const loadingNative = dependencies.loadNative();

  // A failed load is retried below, for the dialog; this only keeps it from going unhandled.
  void loadingNative.then(() => dependencies.onNativeLoaded?.()).catch(() => {});

  try {
    const { setup, lifecycle, started, failed } = await openWindow(dependencies, loadingNative);

    fail = failed;
    application = await dependencies.startApplication(setup);
    started(application);
    dependencies.onStarted(lifecycle);

    return true;
  } catch (error) {
    fail?.(error);
    // The dialog only says Visor couldn't start; the reason goes to stderr, or the journal on Linux.
    console.error('Visor could not start:', error instanceof Error ? error.message : error);

    try {
      if (application) {
        application.rejectNewRequests();
        await application.close();
      }

      const native = await loadingNative.catch(() => dependencies.loadNative());

      await native.reportDesktopStartupFailure(FAILURE);
    } catch {
      console.error('Visor could not start or display its native error dialog.');
    }

    return false;
  }
};
