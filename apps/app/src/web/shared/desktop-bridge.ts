import { useSyncExternalStore } from 'react';

import type { DesktopBrowserBridge } from '~/desktop/interactions';

export const desktopBridge = (): DesktopBrowserBridge | undefined =>
  typeof window === 'undefined' ? undefined : window.visorDesktop;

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

export const useDesktopInstances = () =>
  useSyncExternalStore(followInstances, windowInstances, windowInstances);

export const windowInstance = () =>
  desktopBridge()?.instances.find((instance) => instance.url === location.origin);

export const windowName = () => windowInstance()?.name ?? location.host;
