import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { BrowserFrameInput, BrowserTabInput } from '@visor/shared/conversation';
import { WorkflowControlError } from '@visor/shared/responses';

import { disposeChromeContext } from '@/server/browser/context';
import { type DesktopBrowsers } from '@/server/browser/desktop';
import { type ChatPanes } from '@/server/browser/panes';
import { captureView, pickElement } from '@/server/browser/pick';
import { abortable, memoPromise } from '@/server/cache/promises';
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
  tools: { desktopBrowsers: DesktopBrowsers; panes: ChatPanes };
  listDevServers?: typeof listDevServers;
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
    tools: { desktopBrowsers, panes },
  } = options;

  const idOf = async (key: string) => String((await engine.conversationFor(key)).id);

  const ownOnly = (id: string, what: string) => {
    if (panes.elsewhere(id)) throw new WorkflowControlError('unavailable', what);
  };

  const stopBrowser = async (key: string) => {
    const conversation = await engine.conversationFor(key);

    await panes.stop(String(conversation.id));
    await disposeChromeContext(harness, conversation.id, context).catch(() => {
      logger.warning('The chat browser context could not close.');
    });
  };

  return {
    devServers: sharedDevServers(options.listDevServers),
    favicon: desktopBrowsers.favicon,
    connectWindow: panes.connect,
    openBrowser: async (key: string) => panes.open(await idOf(key)),
    stopBrowser,
    browserTab: async (key: string, input: BrowserTabInput, signal: AbortSignal) =>
      panes.changeTab(await idOf(key), input, signal),
    /** Delivers a popup's message inside a frame of its opener, with the frame's reply. */
    frameMessage: async (key: string, input: BrowserFrameInput, signal: AbortSignal) => {
      const id = await idOf(key);

      ownOnly(id, "Popups can't message their opener in a pane on another computer yet.");

      return desktopBrowsers.frameMessage(id, input, signal);
    },
    /** An element the owner picks in the pane, or the whole view; nothing when they cancel. */
    pickInBrowser: async (key: string, mode: 'element' | 'view', signal: AbortSignal) => {
      const id = await idOf(key);

      ownOnly(id, "Picking doesn't work in a pane on another computer yet.");

      const url = await desktopBrowsers.debuggerUrl(id, signal);

      if (!url) throw new WorkflowControlError('unavailable', 'Open the browser pane first.');

      return mode === 'view' ? captureView(url, signal) : pickElement(url, signal);
    },
  };
};
