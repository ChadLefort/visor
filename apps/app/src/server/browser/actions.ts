import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { BrowserFrameInput, BrowserTabInput } from '@visor/shared/conversation';
import { WorkflowControlError } from '@visor/shared/responses';

import { disposeChromeContext } from '@/server/browser/context';
import { type DesktopBrowsers } from '@/server/browser/desktop';
import { captureView, pickElement } from '@/server/browser/pick';
import { memoPromise } from '@/server/cache/promises';
import { abortable } from '@/server/integrations/ci-read-cache';
import { type Engine } from '@/server/workflow/engine';

import { listDevServers } from './dev-servers';

const logger = getLogger(['visor', 'browser', 'actions']);

const context = BACKGROUND_CONTEXT;

/** How long one look at the listening ports answers the panes polling, so they share it. */
const DEV_SERVERS_REUSE_MS = 3_000;
/** How long that look may take, as no one page's request owns it. */
const DEV_SERVERS_TIMEOUT_MS = 10_000;

type BrowserActionsOptions = {
  harness: Harness;
  engine: Engine;
  tools: { desktopBrowsers: DesktopBrowsers };
};

/**
 * The dev servers, one look shared by the requests close together. A page that goes away stops
 * waiting; the look goes on for the next one.
 */
export const sharedDevServers = (list = listDevServers) => {
  // The ports are looked at again after DEV_SERVERS_REUSE_MS; servers start and stop on their own
  // time, as no request here does it, so nothing drops the answer sooner.
  const look = memoPromise(() => list(AbortSignal.timeout(DEV_SERVERS_TIMEOUT_MS)), {
    ttlMs: DEV_SERVERS_REUSE_MS,
  });

  return (signal: AbortSignal) => abortable(look(), signal);
};

export const createBrowserActions = (options: BrowserActionsOptions) => {
  const {
    harness,
    engine,
    tools: { desktopBrowsers },
  } = options;

  const stopBrowser = async (key: string) => {
    const conversation = await engine.conversationFor(key);

    desktopBrowsers.stop(String(conversation.id));
    await disposeChromeContext(harness, conversation.id, context).catch(() => {
      logger.warning('The chat browser context could not close.');
    });
  };

  return {
    devServers: sharedDevServers(),
    favicon: desktopBrowsers.favicon,
    connectDesktop: desktopBrowsers.connect,
    openBrowser: async (key: string) => {
      if (!desktopBrowsers.available())
        throw new WorkflowControlError('unavailable', 'The browser pane needs the desktop app.');

      const conversation = await engine.conversationFor(key);

      await desktopBrowsers.open(String(conversation.id), undefined, AbortSignal.timeout(20000));
    },
    stopBrowser,
    /** Opens, switches or closes one of the browser's tabs, as the app does. */
    browserTab: async (key: string, input: BrowserTabInput, signal: AbortSignal) => {
      const conversation = await engine.conversationFor(key);

      await desktopBrowsers.changeTab(String(conversation.id), input, signal);
    },
    /** Delivers a popup's message inside a frame of its opener, with the frame's reply. */
    frameMessage: async (key: string, input: BrowserFrameInput, signal: AbortSignal) => {
      const conversation = await engine.conversationFor(key);

      return desktopBrowsers.frameMessage(String(conversation.id), input, signal);
    },
    /** An element the owner picks in the pane, or the whole view; nothing when they cancel. */
    pickInBrowser: async (key: string, mode: 'element' | 'view', signal: AbortSignal) => {
      const conversation = await engine.conversationFor(key);
      const url = await desktopBrowsers.debuggerUrl(String(conversation.id), signal);

      if (!url) throw new WorkflowControlError('unavailable', 'Open the browser pane first.');

      return mode === 'view' ? captureView(url, signal) : pickElement(url, signal);
    },
  };
};
