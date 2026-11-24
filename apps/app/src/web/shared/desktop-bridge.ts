import { useSyncExternalStore } from 'react';

import type { DesktopBrowserBridge } from '@/desktop/interactions';

/** The desktop app's bridge, which its preload adds before the page runs; none in a browser. */
export const desktopBridge = (): DesktopBrowserBridge | undefined =>
  typeof window === 'undefined' ? undefined : window.visorDesktop;

/** Whether this page is in the desktop app, its own or another instance's page framed inside it. */
export const inDesktopApp = () => desktopBridge() !== undefined;

// Every version of the app gives the backend controls to this computer's own pages only.
const hasBackendControls = (bridge: DesktopBrowserBridge | undefined) =>
  Boolean(bridge?.restartBackend);

/** Whether this page is another instance's, shown in this computer's desktop window. */
export const onAnotherInstance = () => {
  const bridge = desktopBridge();

  return bridge !== undefined && !hasBackendControls(bridge);
};

const unchanging = () => () => {};

/** The server render and hydration have no bridge, so the page renders the same until it has taken over. */
export const useDesktopBridge = () =>
  useSyncExternalStore(unchanging, desktopBridge, () => undefined);

export const useOwnWindow = () => hasBackendControls(useDesktopBridge());

export const windowInstance = () =>
  desktopBridge()?.instances.find((instance) => instance.url === location.origin);

export const windowName = () => windowInstance()?.name ?? location.host;
