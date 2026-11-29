import { useSyncExternalStore } from 'react';

import type { DesktopBrowserBridge } from '~/desktop/interactions';

/** The desktop app's bridge, which its preload adds before the page runs; none in a browser. */
export const desktopBridge = (): DesktopBrowserBridge | undefined =>
  typeof window === 'undefined' ? undefined : window.visorDesktop;

/** Whether this page is in the desktop app, its own or another instance's page framed inside it. */
export const inDesktopApp = () => desktopBridge() !== undefined;

// Every version of the app gives the backend controls to this computer's own pages only.
const hasBackendControls = (bridge: DesktopBrowserBridge | undefined) =>
  Boolean(bridge?.restartBackend);

export const onAnotherInstance = () => {
  const bridge = desktopBridge();

  return bridge !== undefined && !hasBackendControls(bridge);
};

const unchanging = () => () => {};

/** The server render and hydration have no bridge, so the page renders the same until it has taken over. */
export const useDesktopBridge = () =>
  useSyncExternalStore(unchanging, desktopBridge, () => undefined);

export const useOwnWindow = () => hasBackendControls(useDesktopBridge());

const followInstances = (changed: () => void) =>
  desktopBridge()?.onInstances?.(changed) ?? (() => {});

const windowInstances = () => desktopBridge()?.instances;

/** The instances the desktop window switches to, as instances join or leave; none in a browser. */
export const useDesktopInstances = () =>
  useSyncExternalStore(followInstances, windowInstances, windowInstances);

export const windowInstance = () =>
  desktopBridge()?.instances.find((instance) => instance.url === location.origin);

export const windowName = () => windowInstance()?.name ?? location.host;
