import type { QueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { runCommand } from '@visor/ui/commands/registry';
import { param, searchSchema } from '@visor/ui/search-params';
import { createContext, use, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import * as z from 'zod/mini';

type PhoneBridge = { postMessage: (message: unknown) => void };

type PhoneMethods = Record<string, (input: unknown) => unknown>;

type PhoneWindow = {
  webkit?: { messageHandlers?: { visorEditor?: PhoneBridge } };
  visorPhone?: PhoneMethods;
};

/** The iPhone app opens the editor with `?phone=true`, so its first paint already leaves out what the app's bar replaces. */
export const PhoneHostSearchSchema = searchSchema({ phone: param(z.literal(true)) });

let bridge: PhoneBridge | undefined;

/** Tells the iPhone app something, when the page is in it. */
export const tellPhone = (message: unknown) => bridge?.postMessage(message);

/**
 * The iPhone app's editor shows the Code view in a web view under its own bar. There, the page hides
 * the rows that bar stands in for (phone-host.css), lets the app run what the page offers, like
 * Comment on these lines from the iPhone's edit menu, hands comments to the app's own sheets
 * (`code/phone-comments.ts`) and the open files to its title menu (`code/phone-tabs.ts`). Nothing
 * changes anywhere else.
 */
export const startPhoneHost = (win: PhoneWindow, methods: PhoneMethods) => {
  bridge = win.webkit?.messageHandlers?.visorEditor;

  if (!bridge) return false;

  win.visorPhone = { ...methods, run: (command) => runCommand(z.string().parse(command)) };
  bridge.postMessage({ type: 'ready' });

  return true;
};

// Comments and tabs come with the Code view's code, which the root doesn't load.
const hostEditor = (win: PhoneWindow, client: QueryClient, reveal: (line: number) => void) =>
  void Promise.all([import('@/web/code/phone-comments'), import('@/web/code/phone-tabs')]).then(
    ([{ phoneCommentMethods }, { phoneTabMethods, retellTabs }]) => {
      if (startPhoneHost(win, { ...phoneCommentMethods(client, reveal), ...phoneTabMethods }))
        retellTabs();
    },
  );

export const PhoneHostContext = createContext(false);

export const useIsPhoneHost = () => use(PhoneHostContext);

const unchanging = () => () => {};

const hasBridge = () => Boolean((window as PhoneWindow).webkit?.messageHandlers?.visorEditor);

/**
 * Whether the page is in the app: asked for in the address it opened with, or found once the page is
 * up. It stays, since moving around the Code view drops the address's flag.
 */
export const usePhoneHost = (asked: boolean, client: QueryClient) => {
  const router = useRouter();
  const [opened] = useState(asked);
  // The server can't know, so the page finds it once it's hydrated.
  const found = useSyncExternalStore(unchanging, hasBridge, () => false);

  useLayoutEffect(() => {
    const win = window as PhoneWindow;

    if (!hasBridge()) return;

    const reveal = (line: number) =>
      void router.navigate({ to: '/code', search: (previous) => ({ ...previous, line }) });

    hostEditor(win, client, reveal);
  }, [router, client]);

  return opened || found;
};
