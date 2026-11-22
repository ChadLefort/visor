import { useSyncExternalStore } from 'react';

import type { DesktopBrowserBridge } from '@/desktop/interactions';

/** The desktop app's bridge, which its preload adds before the page runs; none in a browser. */
export const desktopBridge = (): DesktopBrowserBridge | undefined =>
  typeof window === 'undefined' ? undefined : window.visorDesktop;

/** Whether this page is in the desktop app, its own or another instance's page framed inside it. */
export const inDesktopApp = () => desktopBridge() !== undefined;

/**
 * Whether this page is another instance's, shown in this computer's desktop window. Every version of
 * the app gives the backend controls to this computer's own pages only.
 */
export const onAnotherInstance = () => {
  const bridge = desktopBridge();

  return bridge !== undefined && !bridge.restartBackend;
};

const unchanging = () => () => {};

/**
 * The bridge for rendering. The server render and hydration have none, so the page renders the
 * same until it has taken over.
 */
export const useDesktopBridge = () =>
  useSyncExternalStore(unchanging, desktopBridge, () => undefined);

/** Whether this page is this computer's own, in its desktop window, as `onAnotherInstance` tells. */
export const useOwnWindow = () => Boolean(useDesktopBridge()?.restartBackend);

/** The instance this page is, from the desktop window's list, which names every instance. */
export const windowInstance = () =>
  desktopBridge()?.instances.find((instance) => instance.url === location.origin);
