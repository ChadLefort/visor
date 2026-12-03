import { getLogger } from '@logtape/logtape';
import { DEFAULT_LAUNCH_COLORS } from '@visor/shared/appearance/launch-colors';
import type { LaunchColors } from '@visor/shared/appearance/launch-colors';
import { DEFAULT_WINDOW_LOOK } from '@visor/shared/appearance/window-look';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import type { PaneSeen } from '@visor/shared/browser/browser-pane-check';
import { DEFAULT_EDITOR_PREFERENCES } from '@visor/shared/code/editor';
import type { EditorPreferences } from '@visor/shared/code/editor';
import type {
  Instance,
  InstanceColor,
  InstanceIcon,
  InstanceList,
} from '@visor/shared/link/instances';

import type { LaunchTiming } from '~/server/runtime/launch-timing';

import { desktopInstances } from './instances';
import type { DesktopInstance } from './interactions';
import { launchPage } from './launch-page';
import { createDesktopLifecycle } from './lifecycle';
import type { DesktopLifetime } from './lifecycle';
import { classifyNavigation, ownedOrigin } from './navigation';
import { createTrustedClaim } from './protocol';

const logger = getLogger(['visor', 'desktop']);

export type DesktopApplication = DesktopLifetime & {
  origin: string;
  claimSession: () => Promise<{ claim: string }>;
  stopBackend?: () => Promise<void>;
  reportLaunch?: (timing: LaunchTiming) => Promise<void>;
  paneHost?: () => Promise<string | undefined>;
  paneSeen?: (seen: PaneSeen) => Promise<void>;
  followInstances?: (changed: (list: InstanceList) => void) => void;
};

export type DesktopWindowSetup = {
  origin: string;
  instances?: readonly Instance[];
  name?: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  windowLook?: WindowLook;
  saveWindowLook?: (look: WindowLook) => Promise<void>;
  launchColors?: LaunchColors;
  saveLaunchColors?: (colors: LaunchColors) => Promise<void>;
  editorPreferences?: EditorPreferences;
  saveEditorPreferences?: (preferences: EditorPreferences) => Promise<void>;
};

export type DesktopLaunch = {
  setup: DesktopWindowSetup;
  application: Promise<DesktopApplication>;
  shown?: () => void;
  loaded?: (application: DesktopApplication) => void;
};

export type DesktopWindow = {
  setFullScreen: (enabled: boolean) => void;
  isFullScreen: () => boolean;
  setInstances: (instances: readonly DesktopInstance[]) => void;
};

export type DesktopHost = {
  createWindow: (options: {
    origin: string;
    launchPage: string;
    launchShown: number;
    opened: Promise<unknown>;
    claimSession: () => Promise<{ claim: string }>;
    instances: readonly DesktopInstance[];
    look: WindowLook;
    saveLook: (look: WindowLook) => void;
    launchColors: LaunchColors;
    saveLaunchColors: (colors: LaunchColors) => void;
    editorPreferences: EditorPreferences;
    saveEditorPreferences: (preferences: EditorPreferences) => Promise<void>;
    onLaunchShown?: () => void;
    onPageLoaded?: () => void;
    paneHost: () => Promise<string | undefined>;
    paneSeen: (seen: PaneSeen) => Promise<void>;
  }) => DesktopWindow;
  onBeforeQuit: (callback: (event: { response?: { allow: boolean } }) => void) => void;
  onQuit: (callback: () => void) => void;
  onStopBackend?: (callback: (restart?: boolean) => Promise<void>) => void;
  relaunch?: () => void;
  onEscape: (callback: () => void) => void;
  onToggleFullScreen: (callback: () => void) => void;
  openExternal: (url: string) => boolean;
  quit: () => void;
  reportShutdownFailure: () => void;
};

const followApplication = (pending: Promise<DesktopApplication>) => {
  let current: DesktopApplication | undefined;
  let detached = false;

  void pending.then(
    (application) => {
      current = application;

      if (detached) application.rejectNewRequests();
    },
    () => {},
  );

  const lifetime: DesktopLifetime = {
    rejectNewRequests: () => {
      detached = true;
      current?.rejectNewRequests();
    },
    close: async () => {
      await current?.close();
    },
  };

  return { lifetime, current: () => current };
};

const bindDesktopLifetime = (
  { lifetime, current }: ReturnType<typeof followApplication>,
  host: DesktopHost,
) => {
  const lifecycle = createDesktopLifecycle(lifetime, host.quit);
  let stoppingBackend = false;

  const requestQuit = () => {
    if (stoppingBackend) {
      return;
    }

    void lifecycle.shutdown().catch(() => host.reportShutdownFailure());
  };

  host.onBeforeQuit((event) => {
    if (lifecycle.state === 'closed') return;

    event.response = { allow: false };
    requestQuit();
  });
  host.onQuit(requestQuit);
  host.onStopBackend?.(async (restart) => {
    const application = current();

    if (stoppingBackend || !application?.stopBackend) {
      return;
    }

    stoppingBackend = true;

    try {
      lifecycle.assertRunning();
      await application.stopBackend();

      // Set up before quitting, which can end this process before it returns.
      if (restart) host.relaunch?.();

      await lifecycle.shutdown();
    } catch {
      host.reportShutdownFailure();
    } finally {
      stoppingBackend = false;
    }
  });

  return lifecycle;
};

// The page sends its theme's colors on every load, so only a change is written.
const launchColorsOf = (setup: DesktopWindowSetup) => {
  let kept = setup.launchColors ?? DEFAULT_LAUNCH_COLORS;

  return {
    launchColors: kept,
    saveLaunchColors: (colors: LaunchColors) => {
      if (colors.background === kept.background && colors.accent === kept.accent) return;

      kept = colors;
      void setup.saveLaunchColors?.(colors).catch((error: unknown) => {
        logger.warning('Visor could not save the launch colors: {error}', { error });
      });
    },
  };
};

const paneBridge = (application: Promise<DesktopApplication>) => ({
  paneHost: async () => (await application).paneHost?.(),
  paneSeen: async (seen: PaneSeen) => {
    await (await application).paneSeen?.(seen);
  },
});

export const attachDesktopHost = (launch: DesktopLaunch, host: DesktopHost) => {
  const { setup } = launch;
  const origin = ownedOrigin(`${setup.origin}/`);
  const lifecycle = bindDesktopLifetime(followApplication(launch.application), host);
  const colors = launchColorsOf(setup);

  const window = host.createWindow({
    origin,
    launchPage: launchPage(colors.launchColors),
    ...colors,
    launchShown: Date.now(),
    opened: launch.application,
    claimSession: createTrustedClaim(
      async () => (await launch.application).claimSession(),
      lifecycle.assertRunning,
    ),
    instances: desktopInstances(origin, setup.instances ?? [], setup),
    look: setup.windowLook ?? DEFAULT_WINDOW_LOOK,
    editorPreferences: setup.editorPreferences ?? DEFAULT_EDITOR_PREFERENCES,
    saveEditorPreferences: async (preferences) => {
      if (!setup.saveEditorPreferences) {
        throw new Error('Update the desktop app to save editor preferences.');
      }

      await setup.saveEditorPreferences(preferences);
    },
    saveLook: (look) => {
      void setup.saveWindowLook?.(look).catch((error: unknown) => {
        logger.warning('Visor could not save the window look: {error}', { error });
      });
    },
    onLaunchShown: launch.shown,
    ...paneBridge(launch.application),
    onPageLoaded: () => {
      void launch.application.then((application) => launch.loaded?.(application));
    },
  });

  void launch.application.then(
    (application) =>
      application.followInstances?.((list) =>
        window.setInstances(desktopInstances(origin, list.instances, list)),
      ),
    () => {},
  );

  host.onEscape(() => window.setFullScreen(false));
  host.onToggleFullScreen(() => window.setFullScreen(!window.isFullScreen()));

  const openExternal = (url: unknown) => {
    lifecycle.assertRunning();

    if (classifyNavigation(url, origin) !== 'external' || typeof url !== 'string') return false;

    return host.openExternal(url);
  };

  return { lifecycle, openExternal };
};
