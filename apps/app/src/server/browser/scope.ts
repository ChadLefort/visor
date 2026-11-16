import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { SettingsValues } from '@visor/shared/settings';
import { isGeneralChat } from '@visor/shared/types';

import type { Vault } from '@/server/vault/bitwarden';
import { readOwnedItem } from '@/server/workflow/documents';

import { BrowserUnreachable } from './cdp';
import { chromePages, openChromePage } from './context';
import { type DesktopBrowsers, PaneMissing } from './desktop';
import type { BrowserScopeResolver } from './tools';

/**
 * The browser a conversation's tools drive: the desktop app's pane, or configured Chrome. Any site
 * is open to every conversation; general chats browse in Chrome's own profile, keeping sign-ins,
 * with the agent's vault logins, while others get a private context each. A conversation whose pane
 * never appeared, as when it isn't open in the window, uses configured Chrome until it has one,
 * once that Chrome has opened a page for it.
 */
export const resolveBrowserScope = (
  desktopBrowsers: DesktopBrowsers,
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
            list: (listApi: ToolExecutionApi, listContext: Context) =>
              chromePages(listApi, listContext, general),
            open: (openApi: ToolExecutionApi, url: string, openContext: Context) =>
              openChromePage(openApi, endpoint, url, openContext, general),
          },
        }
      : undefined;

    const stayInChrome = chrome && inChrome.has(ownerKey) && !desktopBrowsers.get(ownerKey);

    if (desktopBrowsers.available() && !stayInChrome)
      return {
        ...scope,
        chromeEndpoint: desktopBrowsers.endpoint,
        owned: {
          list: async () => desktopBrowsers.pages(ownerKey),
          open: async (openApi, url, openContext) => {
            try {
              return await desktopBrowsers.open(
                ownerKey,
                url,
                openContext.abortSignal ?? AbortSignal.timeout(30000),
              );
            } catch (error) {
              if (!chrome || !(error instanceof PaneMissing)) throw error;

              // A Chrome that isn't running leaves the next call to try the pane again, and the
              // agent hears that neither browser was there, not only the one it never asked for.
              const page = await chrome.owned
                .open(openApi, url, openContext)
                .catch((failure: unknown) => {
                  if (!(failure instanceof BrowserUnreachable)) throw failure;

                  throw new Error(
                    `The browser pane didn't appear, and the Chrome at ${endpoint} set in Settings isn't answering. Ask the owner to open this chat in the Visor window, or to start that Chrome with remote debugging, then try again.`,
                    { cause: failure },
                  );
                });

              inChrome.add(ownerKey);

              return page;
            }
          },
        },
      };

    if (chrome) return chrome;

    throw new Error(
      'No browser is available. Open the Visor desktop app, or set a Chrome endpoint in Settings under Advanced.',
    );
  };
};
