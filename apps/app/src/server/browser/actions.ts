import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { BrowserFrameInput, BrowserTabInput } from '@visor/shared/conversation';
import { WorkflowControlError } from '@visor/shared/responses';

import { disposeChromeContext } from '@/server/browser/context';
import { type DesktopBrowsers, PaneMissing } from '@/server/browser/desktop';
import { captureView, pickElement } from '@/server/browser/pick';
import { type RelayedPanes } from '@/server/browser/relay/client';
import { abortable, memoPromise } from '@/server/cache/promises';
import { PaneRefusedError } from '@/server/link/pane';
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
  tools: { desktopBrowsers: DesktopBrowsers; relayedPanes: RelayedPanes };
};

// The owner hears why a pane on another computer didn't do what they asked, in Visor's words.
const paneRefused = (error: unknown): never => {
  if (error instanceof PaneMissing) throw new WorkflowControlError('unavailable', error.message);

  if (!(error instanceof PaneRefusedError)) throw error;

  throw new WorkflowControlError(
    'unavailable',
    error.refusal.code === 'off'
      ? "Turn on Let linked instances use this Mac's browser pane in that computer's Settings."
      : "The browser pane on the other computer couldn't do that. Try again.",
  );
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

type Browsers = BrowserActionsOptions['tools'];

// Whether the chat's pane is on another computer, by the rule its tools follow.
const relayed = ({ desktopBrowsers, relayedPanes }: Browsers, id: string) =>
  relayedPanes.placement(id, desktopBrowsers.available()) !== undefined;

// The globe opens the chat's pane where its tools would find it: here, or on another computer.
const openPane = async (browsers: Browsers, id: string) => {
  const { desktopBrowsers, relayedPanes } = browsers;

  if (relayed(browsers, id)) {
    await relayedPanes.open(id, undefined, AbortSignal.timeout(20000)).catch(paneRefused);

    return;
  }

  if (!desktopBrowsers.available())
    throw new WorkflowControlError('unavailable', 'The browser pane needs the desktop app.');

  await desktopBrowsers.open(id, undefined, AbortSignal.timeout(20000));
};

const changePaneTab = async (
  browsers: Browsers,
  id: string,
  input: BrowserTabInput,
  signal: AbortSignal,
) => {
  if (relayed(browsers, id)) {
    await browsers.relayedPanes.changeTab(id, input, signal).catch(paneRefused);

    return;
  }

  await browsers.desktopBrowsers.changeTab(id, input, signal);
};

export const createBrowserActions = (options: BrowserActionsOptions) => {
  const {
    harness,
    engine,
    tools: { desktopBrowsers, relayedPanes },
  } = options;

  const stopBrowser = async (key: string) => {
    const conversation = await engine.conversationFor(key);

    desktopBrowsers.stop(String(conversation.id));
    await relayedPanes.stop(String(conversation.id));
    await disposeChromeContext(harness, conversation.id, context).catch(() => {
      logger.warning('The chat browser context could not close.');
    });
  };

  return {
    devServers: sharedDevServers(),
    favicon: desktopBrowsers.favicon,
    connectDesktop: desktopBrowsers.connect,
    connectPaneHost: relayedPanes.connect,
    openBrowser: async (key: string) =>
      openPane(options.tools, String((await engine.conversationFor(key)).id)),
    stopBrowser,
    browserTab: async (key: string, input: BrowserTabInput, signal: AbortSignal) =>
      changePaneTab(options.tools, String((await engine.conversationFor(key)).id), input, signal),
    /** Delivers a popup's message inside a frame of its opener, with the frame's reply. */
    frameMessage: async (key: string, input: BrowserFrameInput, signal: AbortSignal) => {
      const id = String((await engine.conversationFor(key)).id);

      // Popups' messages aren't relayed to a pane on another computer.
      if (relayed(options.tools, id)) return;

      return desktopBrowsers.frameMessage(id, input, signal);
    },
    /** An element the owner picks in the pane, or the whole view; nothing when they cancel. */
    pickInBrowser: async (key: string, mode: 'element' | 'view', signal: AbortSignal) => {
      const id = String((await engine.conversationFor(key)).id);

      if (relayed(options.tools, id))
        throw new WorkflowControlError(
          'unavailable',
          "Picking doesn't work in a pane on another computer yet.",
        );

      const url = await desktopBrowsers.debuggerUrl(id, signal);

      if (!url) throw new WorkflowControlError('unavailable', 'Open the browser pane first.');

      return mode === 'view' ? captureView(url, signal) : pickElement(url, signal);
    },
  };
};
