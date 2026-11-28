import type { QueryClient } from '@tanstack/react-query';
import type { BrowserFrameInput } from '@visor/shared/conversation';
import { call } from '@visor/ui/api';
import { createStore, useStore } from 'zustand';

import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

import {
  desktopBrowserId,
  desktopBrowserView,
  forgetDesktopTab,
  openDesktopTab,
  pageOpenedTabs,
  type ViewHandlers,
} from './views';

type TabChange = { action: 'add' | 'select' | 'close'; tab: string };

export const changeDesktopTab = (key: string, change: TabChange) =>
  call(conversation['browser-tab'].$post({ ...keyed(key), json: change }));

/** Has the backend deliver a popup's message inside a frame of its opener, with the frame's reply. */
export const sendFrameMessage = async (
  key: string,
  message: BrowserFrameInput,
  signal: AbortSignal,
) =>
  (
    await call(
      conversation['browser-frame'].$post({ ...keyed(key), json: message }, { init: { signal } }),
    )
  ).reply;

/**
 * Tells the backend about a tab the app just opened, then loads its first page. A tab the backend
 * turns down frees its view.
 */
export const registerDesktopTab = async (key: string, tab: string, url?: string) => {
  try {
    await changeDesktopTab(key, { action: 'add', tab });

    if (url) desktopBrowserView(key, tab)?.loadURL(url);
  } catch (error) {
    forgetDesktopTab(key, tab);
    throw error;
  }
};

const MAX_PAGE_TABS = 8;

// A tab change a page asked for has no button to show its failure beside, so each ticket's browser
// pane shows its last one with its own tab errors.
const pageFailures = createStore<Record<string, unknown>>()(() => ({}));

export const usePageTabFailure = (key: string) => useStore(pageFailures, (state) => state[key]);

export const clearPageTabFailure = (key: string) => pageFailures.setState({ [key]: undefined });

/**
 * A link asking for a new window opens a tab, in any ticket's browser, shown or hidden, and that
 * tab's page can close it again. A page's `window.open` opens one as its popup.
 */
export const viewHandlers = (client: QueryClient): ViewHandlers => {
  const settle = (key: string, request: Promise<unknown>) => {
    clearPageTabFailure(key);
    void request
      .catch((failure: unknown) => pageFailures.setState({ [key]: failure }))
      .finally(() => refreshDashboard(client));
  };

  const handlers: ViewHandlers = {
    newWindow: (key, url, opener) => {
      const browserId = desktopBrowserId(key);

      if (!browserId) return;

      // Each one holds a browser view, so a page can't keep opening them.
      if (pageOpenedTabs(key) >= MAX_PAGE_TABS) {
        pageFailures.setState({ [key]: new Error('That page has opened too many tabs.') });

        return;
      }

      const tab = openDesktopTab(key, browserId, handlers, true, opener);

      settle(key, registerDesktopTab(key, tab, url));
    },
    close: (key, tab) => settle(key, changeDesktopTab(key, { action: 'close', tab })),
    frameMessage: sendFrameMessage,
  };

  return handlers;
};
