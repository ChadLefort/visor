import { DEFAULT_WINDOW_LOOK, type WindowLook } from '@visor/shared/appearance/window-look';
import { DEFAULT_EDITOR_PREFERENCES, type EditorPreferences } from '@visor/shared/code/editor';
import type { Instance, InstanceColor, InstanceIcon } from '@visor/shared/instances';

import { desktopInstances } from './instances';
import type { DesktopInstance } from './interactions';
import { createDesktopLifecycle, type DesktopLifetime } from './lifecycle';
import { classifyNavigation, ownedOrigin } from './navigation';
import { createTrustedClaim } from './protocol';

export type DesktopApplication = DesktopLifetime & {
  origin: string;
  claimSession: () => Promise<{ claim: string }>;
  stopBackend?: () => Promise<void>;
  /** Other instances saved in Settings, which the window can switch to. */
  instances?: readonly Instance[];
  /** What Settings calls this instance; the window says This Mac without one. */
  name?: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  /** How see-through the window draws, as last saved. */
  windowLook?: WindowLook;
  saveWindowLook?: (look: WindowLook) => Promise<void>;
  editorPreferences?: EditorPreferences;
  saveEditorPreferences?: (preferences: EditorPreferences) => Promise<void>;
};

export type DesktopWindow = {
  setFullScreen: (enabled: boolean) => void;
  isFullScreen: () => boolean;
};

export type DesktopHost = {
  createWindow: (options: {
    origin: string;
    claimSession: () => Promise<{ claim: string }>;
    instances: readonly DesktopInstance[];
    look: WindowLook;
    /** Keeps a changed look for the next launch. */
    saveLook: (look: WindowLook) => void;
    editorPreferences: EditorPreferences;
    saveEditorPreferences: (preferences: EditorPreferences) => Promise<void>;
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

const bindDesktopLifetime = (application: DesktopApplication, host: DesktopHost) => {
  const lifecycle = createDesktopLifecycle(application, host.quit);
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
    if (stoppingBackend || !application.stopBackend) {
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

export const attachDesktopHost = (application: DesktopApplication, host: DesktopHost) => {
  const origin = ownedOrigin(`${application.origin}/`);
  const lifecycle = bindDesktopLifetime(application, host);

  const window = host.createWindow({
    origin,
    claimSession: createTrustedClaim(application.claimSession, lifecycle.assertRunning),
    instances: desktopInstances(origin, application.instances ?? [], application),
    look: application.windowLook ?? DEFAULT_WINDOW_LOOK,
    editorPreferences: application.editorPreferences ?? DEFAULT_EDITOR_PREFERENCES,
    saveEditorPreferences: async (preferences) => {
      if (!application.saveEditorPreferences)
        throw new Error('Update the desktop app to save editor preferences.');

      await application.saveEditorPreferences(preferences);
    },
    saveLook: (look) => {
      void application.saveWindowLook?.(look).catch(() => {
        console.error('Visor could not save the window look.');
      });
    },
  });

  host.onEscape(() => window.setFullScreen(false));
  host.onToggleFullScreen(() => window.setFullScreen(!window.isFullScreen()));

  const openExternal = (url: unknown) => {
    lifecycle.assertRunning();

    if (classifyNavigation(url, origin) !== 'external' || typeof url !== 'string') return false;

    return host.openExternal(url);
  };

  return { lifecycle, openExternal };
};
