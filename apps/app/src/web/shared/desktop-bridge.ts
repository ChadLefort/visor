import { useSyncExternalStore } from 'react';

import type { DesktopBrowserBridge } from '~/desktop/interactions';

const BRIDGE_READY = 'visor:desktop-ready';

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

const onBridgeReady = (changed: () => void) => {
  if (typeof window === 'undefined') return () => {};

  window.addEventListener(BRIDGE_READY, changed);

  return () => window.removeEventListener(BRIDGE_READY, changed);
};

/** The server render and hydration have no bridge, so the page renders the same until it has taken over. */
export const useDesktopBridge = () =>
  useSyncExternalStore(onBridgeReady, desktopBridge, () => undefined);

export const useLendsPane = () => {
  const bridge = useDesktopBridge();

  return hasBackendControls(bridge) && bridge?.capabilities.pane !== false;
};

export const useBackendOutlivesApp = () => {
  const bridge = useDesktopBridge();

  return hasBackendControls(bridge) && bridge?.capabilities.background !== false;
};

const followInstances = (changed: () => void) => {
  let stopList = desktopBridge()?.onInstances?.(changed);

  const stopReady = onBridgeReady(() => {
    stopList?.();
    stopList = desktopBridge()?.onInstances?.(changed);
    changed();
  });

  return () => {
    stopReady();
    stopList?.();
  };
};

const windowInstances = () => desktopBridge()?.instances;

export const useDesktopInstances = () =>
  useSyncExternalStore(followInstances, windowInstances, windowInstances);

export const windowInstance = () =>
  desktopBridge()?.instances.find((instance) => instance.url === location.origin);

export const windowName = () => windowInstance()?.name ?? location.host;
