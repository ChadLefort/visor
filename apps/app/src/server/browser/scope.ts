import type { SettingsValues } from '@visor/shared/settings';
import { isGeneralChat } from '@visor/shared/types';

import type { Vault } from '@/server/vault/bitwarden';
import { readOwnedItem } from '@/server/workflow/documents';

import { BrowserUnreachable } from './cdp';
import { chromePages, openChromePage } from './context';
import { type DesktopBrowsers, PaneMissing } from './desktop';
import type { OwnedPages } from './page';
import type { RelayedPanes } from './relay/client';
import type { BrowserScopeResolver } from './tools';

type ChromeScope = { chromeEndpoint: string; owned: OwnedPages };

/**
 * Opens with a pane, and in configured Chrome instead when the pane never appeared. A Chrome that
 * isn't running leaves the next call to try the pane again, and the agent hears that neither
 * browser was there, not only the one it never asked for.
 */
const orChrome =
  (open: OwnedPages['open'], chrome: ChromeScope | undefined, inChrome: () => void) =>
  async (url: string, signal?: AbortSignal) => {
    try {
      return await open(url, signal);
    } catch (error) {
      if (!chrome || !(error instanceof PaneMissing)) throw error;

      const page = await chrome.owned.open(url).catch((failure: unknown) => {
        if (!(failure instanceof BrowserUnreachable)) throw failure;

        throw new Error(
          `The browser pane didn't appear, and the Chrome at ${chrome.chromeEndpoint} set in Settings isn't answering. Ask the owner to open this chat in the Visor window, or to start that Chrome with remote debugging, then try again.`,
          { cause: failure },
        );
      });

      inChrome();

      return page;
    }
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
  relayedPanes: RelayedPanes,
  readSettings: () => Promise<Pick<SettingsValues, 'chromeEndpoint'>>,
  vault: Vault,
): BrowserScopeResolver => {
  const inChrome = new Set<string>();

  return async (api, toolContext) => {
    const { owner, item } = await readOwnedItem(api, api.conversationId, toolContext);
    const ownerKey = String(owner);
    const settings = await readSettings();
    const general = Boolean(item && isGeneralChat(item));

    // A chat working in its folder reads credentials from that folder; a general chat gets the vault.
    const scope = {
      workspace: item?.workspace ?? item?.sourceRepo,
      sandboxed: item?.sandboxed === true,
      ...(general ? { vault } : {}),
    };

    const endpoint = settings.chromeEndpoint;

    // Configured Chrome, in Chrome's own profile for a general chat.
    const chrome = endpoint
      ? {
          ...scope,
          chromeEndpoint: endpoint,
          owned: {
            list: async () => chromePages(api, toolContext, general),
            open: async (url: string) => openChromePage(api, endpoint, url, toolContext, general),
          },
        }
      : undefined;

    const fallback = (open: OwnedPages['open']) =>
      orChrome(open, chrome, () => inChrome.add(ownerKey));

    const stayInChrome =
      chrome &&
      inChrome.has(ownerKey) &&
      !desktopBrowsers.get(ownerKey) &&
      !relayedPanes.get(ownerKey);

    const host = stayInChrome
      ? undefined
      : relayedPanes.placement(ownerKey, desktopBrowsers.available());

    if (host)
      return {
        ...scope,
        relay: {
          host,
          conversation: ownerKey,
          run: (operation, body, signal) => relayedPanes.run(host.url, operation, body, signal),
          open: fallback(async (url, signal) => {
            const screen = await relayedPanes.open(
              ownerKey,
              url,
              signal ?? AbortSignal.timeout(30000),
            );

            if (!screen)
              throw new Error(`The pane on ${host.name} didn't say which page it opened.`);

            return screen;
          }),
        },
      };

    if (desktopBrowsers.available() && !stayInChrome)
      return {
        ...scope,
        chromeEndpoint: desktopBrowsers.endpoint,
        owned: {
          list: async () => desktopBrowsers.pages(ownerKey),
          open: fallback(async (url, signal) =>
            desktopBrowsers.open(ownerKey, url, signal ?? AbortSignal.timeout(30000)),
          ),
        },
      };

    if (chrome) return chrome;

    throw new Error(
      'No browser is available. Open the Visor desktop app, or set a Chrome endpoint in Settings under Advanced.',
    );
  };
};
