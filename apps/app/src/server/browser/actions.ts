import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { Favorite } from '@visor/shared/browser/new-tab-choices';
import type { SearchEngine } from '@visor/shared/browser/search-engine';
import type { BrowserFrameInput, BrowserTabInput } from '@visor/shared/chats/conversation';
import { RequestError } from '@visor/shared/responses';

import { disposeChromeContext } from '~/server/browser/context';
import type { DesktopBrowsers } from '~/server/browser/desktop';
import type { ChatPanes } from '~/server/browser/panes';
import { captureView, pickElement } from '~/server/browser/pick';
import { abortable, memoPromise } from '~/server/cache/promises';
import { fetchPageIcon } from '~/server/images/remote-image';
import type { Engine } from '~/server/workflow/engine';

import { listDevServers } from './dev-servers';
import { createBrowserSuggestions } from './suggestions';
import type { BrowserSuggestions } from './suggestions';

const logger = getLogger(['visor', 'browser', 'actions']);

const context = BACKGROUND_CONTEXT;

const DEV_SERVERS_REUSE_MS = 3000;
const DEV_SERVERS_TIMEOUT_MS = 10_000;

type BrowserActionsOptions = {
  harness: Harness;
  engine: Engine;
  tools: { desktopBrowsers: DesktopBrowsers; panes: ChatPanes };
  listDevServers?: typeof listDevServers;
  suggestions?: BrowserSuggestions;
  searchEngine: () => Promise<SearchEngine>;
  favorites: () => Promise<readonly Favorite[]>;
};

const sharedDevServers = (list = listDevServers) => {
  // The ports are looked at again after DEV_SERVERS_REUSE_MS; servers start and stop on their own
  // time, as no request here does it, so nothing drops the answer sooner.
  const look = memoPromise(() => list(AbortSignal.timeout(DEV_SERVERS_TIMEOUT_MS)), {
    ttlMs: DEV_SERVERS_REUSE_MS,
  });

  return (signal: AbortSignal) => abortable(look(), signal);
};

const pickFromTarget = async (
  desktopBrowsers: DesktopBrowsers,
  id: string,
  mode: 'element' | 'view',
  signal: AbortSignal,
  tab?: string,
) => {
  const target =
    (await desktopBrowsers.target?.(id, signal, tab)) ??
    (await desktopBrowsers.debuggerUrl(id, signal, tab));

  if (!target) {
    throw new RequestError(
      'unavailable',
      tab && desktopBrowsers.get(id)
        ? 'That browser tab is not ready yet. Try again.'
        : 'Open the browser pane first.',
    );
  }

  return mode === 'view' ? captureView(target, signal) : pickElement(target, signal);
};

export const createBrowserActions = (options: BrowserActionsOptions) => {
  const {
    harness,
    engine,
    tools: { desktopBrowsers, panes },
  } = options;

  const idOf = async (key: string) => String((await engine.conversationFor(key)).id);

  const ownOnly = (id: string, what: string) => {
    if (panes.elsewhere(id)) throw new RequestError('unavailable', what);
  };

  const favicon = async (url: string, signal: AbortSignal) => {
    const reported = await desktopBrowsers.favicon(url, signal);

    if (reported) return reported;

    const page = (await options.favorites()).find(({ icon }) => icon === url)?.url;

    return page === undefined ? undefined : fetchPageIcon(url, page, signal);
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
    favicon,
    suggestions: options.suggestions ?? createBrowserSuggestions({ engine: options.searchEngine }),
    connectWindow: panes.connect,
    openBrowser: async (key: string, url?: string) => panes.open(await idOf(key), url),
    stopBrowser,
    browserTab: async (key: string, input: BrowserTabInput, signal: AbortSignal) =>
      panes.changeTab(await idOf(key), input, signal),
    frameMessage: async (key: string, input: BrowserFrameInput, signal: AbortSignal) => {
      const id = await idOf(key);

      ownOnly(id, "Popups can't message their opener in a pane on another computer yet.");

      return desktopBrowsers.frameMessage(id, input, signal);
    },
    pickInBrowser: async (
      key: string,
      mode: 'element' | 'view',
      signal: AbortSignal,
      tab?: string,
    ) => {
      const id = await idOf(key);

      ownOnly(id, "Picking doesn't work in a pane on another computer yet.");

      return pickFromTarget(desktopBrowsers, id, mode, signal, tab);
    },
  };
};
