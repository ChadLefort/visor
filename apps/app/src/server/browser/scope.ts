import { isGeneralChat } from '@visor/shared/chats/ticket';
import type { SettingsValues } from '@visor/shared/settings/settings';

import type { Vault } from '~/server/vault/bitwarden';
import { readOwnedItem } from '~/server/workflow/documents';

import { BrowserUnreachable } from './cdp';
import { chromePages, openChromePage } from './context';
import { PaneMissing } from './desktop';
import type { DesktopBrowsers } from './desktop';
import type { BrowserConfig, OwnedPages } from './page';
import type { ChatPanes } from './panes';
import type { BrowserScopeResolver } from './tools';

type ChromeScope = BrowserConfig & { owned: OwnedPages };

/**
 * Opens with a pane, and in configured Chrome instead when the pane never appeared. A Chrome that
 * isn't running leaves the next call to try the pane again, and the agent hears that neither
 * browser was there, not only the one it never asked for.
 */
const orChrome =
  (
    open: (url: string, signal?: AbortSignal) => Promise<string>,
    chrome: ChromeScope | undefined,
    inChrome: () => void,
  ): OwnedPages['open'] =>
  async (url, signal) => {
    try {
      return { page: await open(url, signal) };
    } catch (error) {
      if (!chrome || !(error instanceof PaneMissing)) throw error;

      const { page } = await chrome.owned.open(url).catch((error: unknown) => {
        if (!(error instanceof BrowserUnreachable)) throw error;

        throw new Error(
          `The browser pane didn't appear, and the Chrome at ${chrome.chromeEndpoint} set in Settings isn't answering. Ask the owner to open this chat in the Visor window, or to start that Chrome with remote debugging, then try again.`,
          { cause: error },
        );
      });

      inChrome();

      return { page, chrome };
    }
  };

type BaseScope = {
  workspace: string | undefined;
  sandboxed: boolean;
  vault?: Vault;
};

const configuredChrome = (
  endpoint: string,
  scope: BaseScope,
  api: Parameters<BrowserScopeResolver>[0],
  toolContext: Parameters<BrowserScopeResolver>[1],
  general: boolean,
) => ({
  ...scope,
  chromeEndpoint: endpoint,
  owned: {
    list: async () => chromePages(api, toolContext, general),
    open: async (url: string) => ({
      page: await openChromePage(api, endpoint, url, toolContext, general),
    }),
  },
});

const desktopScope = (
  desktopBrowsers: DesktopBrowsers,
  scope: BaseScope,
  ownerKey: string,
  fallback: (open: Parameters<typeof orChrome>[0]) => OwnedPages['open'],
) => {
  const { transport } = desktopBrowsers;

  return {
    ...scope,
    ...(transport ? { transport } : { chromeEndpoint: desktopBrowsers.endpoint }),
    owned: {
      list: async () => desktopBrowsers.pages(ownerKey),
      open: fallback(async (url, signal) =>
        desktopBrowsers.open(ownerKey, url, signal ?? AbortSignal.timeout(30_000)),
      ),
    },
  };
};

/**
 * The browser a conversation's tools drive: the desktop app's pane, a pane on another linked
 * computer whose window shows this instance, or configured Chrome. Any site is open to every
 * conversation; general chats browse in Chrome's own profile, keeping sign-ins, with the agent's
 * vault logins, while others get a private context each. A conversation whose pane never
 * appeared, as when it isn't open in the window, uses configured Chrome until it has one, once
 * that Chrome has opened a page for it.
 */
export const resolveBrowserScope = (
  desktopBrowsers: DesktopBrowsers,
  panes: ChatPanes,
  readSettings: () => Promise<Pick<SettingsValues, 'chromeEndpoint'>>,
  vault: Vault,
): BrowserScopeResolver => {
  const inChrome = new Set<string>();

  return async (api, toolContext) => {
    const { owner, item } = await readOwnedItem(api, api.conversationId, toolContext);
    const ownerKey = String(owner);
    const settings = await readSettings();
    const general = Boolean(item && isGeneralChat(item));

    const scope: BaseScope = {
      workspace: item?.workspace ?? item?.sourceRepo,
      sandboxed: item?.sandboxed === true,
      ...(general ? { vault } : {}),
    };

    const endpoint = settings.chromeEndpoint;

    // Configured Chrome, in Chrome's own profile for a general chat.
    const chrome = endpoint
      ? configuredChrome(endpoint, scope, api, toolContext, general)
      : undefined;

    const fallback = (open: Parameters<typeof orChrome>[0]) =>
      orChrome(open, chrome, () => inChrome.add(ownerKey));

    const stayInChrome = chrome && inChrome.has(ownerKey) && !panes.get(ownerKey);
    const relay = stayInChrome ? undefined : panes.place(ownerKey);

    if (relay) {
      const open = fallback(relay.open);

      return {
        ...scope,
        relayed: true,
        relay: { ...relay, open: async (url, signal) => (await open(url, signal)).page },
      };
    }

    if (desktopBrowsers.available() && !stayInChrome) {
      return desktopScope(desktopBrowsers, scope, ownerKey, fallback);
    }

    if (chrome) return chrome;

    throw new Error(
      'No browser is available. Open the Visor desktop app, or set a Chrome debugging address in Settings, Browser.',
    );
  };
};
