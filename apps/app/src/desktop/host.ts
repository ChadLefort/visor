import { getLogger } from '@logtape/logtape';
import { DEFAULT_LAUNCH_COLORS, type LaunchColors } from '@visor/shared/appearance/launch-colors';
import { DEFAULT_WINDOW_LOOK, type WindowLook } from '@visor/shared/appearance/window-look';
import type { PaneSeen } from '@visor/shared/browser-pane-check';
import { DEFAULT_EDITOR_PREFERENCES, type EditorPreferences } from '@visor/shared/code/editor';
import type { Instance, InstanceColor, InstanceIcon, InstanceList } from '@visor/shared/instances';

import type { LaunchTiming } from '~/server/runtime/launch-timing';

import { desktopInstances } from './instances';
import type { DesktopInstance } from './interactions';
import { launchPage } from './launch-page';
import { createDesktopLifecycle, type DesktopLifetime } from './lifecycle';
import { classifyNavigation, ownedOrigin } from './navigation';
import { createTrustedClaim } from './protocol';

const logger = getLogger(['visor', 'desktop']);

export type DesktopApplication = DesktopLifetime & {
  origin: string;
  claimSession: () => Promise<{ claim: string }>;
  stopBackend?: () => Promise<void>;
  /** Hands the launcher's times to the backend's log, since the launcher has none of its own. */
  reportLaunch?: (timing: LaunchTiming) => Promise<void>;
  paneHost?: () => Promise<string | undefined>;
  paneSeen?: (seen: PaneSeen) => Promise<void>;
  /** Hands `changed` the backend's instance list, and again each time it changes. */
  followInstances?: (changed: (list: InstanceList) => void) => void;
};

/** What the window needs to open, read from the profile's own files before the backend answers. */
export type DesktopWindowSetup = {
  /** Where the app's page will be, which its preload and navigation rules are bound to. */
  origin: string;
  /** Other instances saved in Settings, which the window can switch to. */
  instances?: readonly Instance[];
  /** What Settings calls this instance; the window says This Mac without one. */
  name?: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  /** How see-through the window draws, as last saved. */
  windowLook?: WindowLook;
  saveWindowLook?: (look: WindowLook) => Promise<void>;
  /** The colors the window opens in, as this Mac's page last drew its theme. */
  launchColors?: LaunchColors;
  saveLaunchColors?: (colors: LaunchColors) => Promise<void>;
  editorPreferences?: EditorPreferences;
  saveEditorPreferences?: (preferences: EditorPreferences) => Promise<void>;
};

/** A launch: the window opens at once and shows the app once the backend's application is ready. */
export type DesktopLaunch = {
  setup: DesktopWindowSetup;
  /** Settles once the backend answers for `setup.origin`; the window shows its launch page until then. */
  application: Promise<DesktopApplication>;
  /** When the window has drawn its launch page. */
  shown?: () => void;
  /** When the app's page has loaded. */
  loaded?: (application: DesktopApplication) => void;
};

export type DesktopWindow = {
  setFullScreen: (enabled: boolean) => void;
  isFullScreen: () => boolean;
  /** The instances the window switches to from now on. */
  setInstances: (instances: readonly DesktopInstance[]) => void;
};

export type DesktopHost = {
  createWindow: (options: {
    origin: string;
    /** What the window shows until `opened` settles: a page that runs no script and loads nothing. */
    launchPage: string;
    /** When the launch page began, in milliseconds since the epoch, for the app page's intro. */
    launchShown: number;
    /** The window loads `origin` once this resolves, and nothing if it rejects. */
    opened: Promise<unknown>;
    claimSession: () => Promise<{ claim: string }>;
    instances: readonly DesktopInstance[];
    look: WindowLook;
    /** Keeps a changed look for the next launch. */
    saveLook: (look: WindowLook) => void;
    /** What the window fills with before the launch page paints. */
    launchColors: LaunchColors;
    /** Keeps the colors this Mac's page last drew its theme in, for the next launch. */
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
  /** `restart` opens Visor again once the backend has stopped, so it starts a fresh one. */
  onStopBackend?: (callback: (restart?: boolean) => Promise<void>) => void;
  /** Opens Visor again after this process exits. */
  relaunch?: () => void;
  onEscape: (callback: () => void) => void;
  onToggleFullScreen: (callback: () => void) => void;
  openExternal: (url: string) => boolean;
  quit: () => void;
  reportShutdownFailure: () => void;
};

/**
 * The application as far as the window's lifetime goes, before and after the backend answers.
 * Closing only detaches the window, so a quit before then has nothing to wait for.
 */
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

// The window asks before the backend has answered, so each call waits for it.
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
      if (!setup.saveEditorPreferences)
        throw new Error('Update the desktop app to save editor preferences.');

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

  // Instances join and leave the group while the window is open, and the backend says when.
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
