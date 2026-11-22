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

/** Each page's one ask for where this Mac is in the link, and its answer once it lands. */
type PaneHostAsk = { address?: string; listeners: Set<() => void> };

const paneHostAsks = new WeakMap<object, PaneHostAsk>();

// Keyed by the bridge, which the preload makes once per page.
const paneHostAsk = () => {
  const bridge = desktopBridge();

  if (!bridge?.paneHost || !onAnotherInstance()) return undefined;

  const known = paneHostAsks.get(bridge);

  if (known) return known;

  const ask: PaneHostAsk = { listeners: new Set() };

  paneHostAsks.set(bridge, ask);
  void bridge
    .paneHost()
    .catch(() => undefined)
    .then((address) => {
      ask.address = address;

      for (const listener of ask.listeners) listener();
    });

  return ask;
};

const subscribePaneHost = (listener: () => void) => {
  const ask = paneHostAsk();

  ask?.listeners.add(listener);

  return () => ask?.listeners.delete(listener);
};

/**
 * Where this Mac is in the link, on another instance's page in its window, once the host says it
 * lends that instance its browser pane; nothing otherwise, or until it answers.
 */
export const usePaneHost = () =>
  useSyncExternalStore(
    subscribePaneHost,
    () => paneHostAsk()?.address,
    () => undefined,
  );

/**
 * The bridge for rendering. The server render and hydration have none, so the page renders the
 * same until it has taken over.
 */
export const useDesktopBridge = () =>
  useSyncExternalStore(unchanging, desktopBridge, () => undefined);
