import { resolve } from 'node:path';

import { attachDesktopHost, type DesktopApplication, type DesktopHost } from '../src/desktop/host';
import type { createDesktopLifecycle } from '../src/desktop/lifecycle';

export const desktopResourcesPath = (entryDirectory: string) => resolve(entryDirectory, '..');

export type StartupFailure = { message: string; detail: string };

type NativeStartup = {
  createElectrobunHost: () => DesktopHost;
  reportDesktopStartupFailure: (failure: StartupFailure) => Promise<void>;
};

type StartupDependencies = {
  startApplication: () => Promise<DesktopApplication>;
  loadNative: () => Promise<NativeStartup>;
  onStarted: (lifecycle: ReturnType<typeof createDesktopLifecycle>) => void;
};

export const startDesktop = async (dependencies: StartupDependencies) => {
  let application: DesktopApplication | undefined;
  let native: NativeStartup | undefined;
  // The window's native side loads while the backend starts, rather than after it answers.
  const loadingNative = dependencies.loadNative();

  // A failed load is retried below, for the dialog; this only keeps it from going unhandled.
  void loadingNative.catch(() => {});

  try {
    application = await dependencies.startApplication();
    native = await loadingNative;

    const { lifecycle } = attachDesktopHost(application, native.createElectrobunHost());

    dependencies.onStarted(lifecycle);

    return true;
  } catch (error) {
    // The dialog only says Visor couldn't start; the reason goes to stderr, or the journal on Linux.
    console.error('Visor could not start:', error instanceof Error ? error.message : error);

    try {
      if (application) {
        application.rejectNewRequests();
        await application.close();
      }

      native ??= await dependencies.loadNative();

      await native.reportDesktopStartupFailure({
        message: 'Visor could not start.',
        detail:
          'The private profile may already be in use or unavailable, the local port may be occupied, or application files may be missing. Quit, close the other Visor instance or resolve the port conflict without stopping unrelated services, then try again. Reinstall Visor if application files are missing.',
      });
    } catch {
      console.error('Visor could not start or display its native error dialog.');
    }

    return false;
  }
};
