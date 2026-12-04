import { useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/types';
import { useState } from 'react';

import { refreshDashboard } from '~/web/data/update-dashboard';

import {
  changeDesktopTab,
  clearPageTabFailure,
  registerDesktopTab,
  usePageTabFailure,
  viewHandlers,
} from './tabs';
import { forgetDesktopTab, openDesktopTab } from './views';

type Browser = NonNullable<Ticket['browser']>;

export type BrowserTab = { id: string; url: string; title: string; favicon?: string };

/**
 * The browser's tabs. A new or chosen tab shows at once; the backend follows, so the agent and the
 * picker use whichever tab is open. A choice lasts until the backend's open tab moves on.
 */
export const useBrowserTabs = (ticketKey: string, browser: Browser) => {
  const client = useQueryClient();
  const [chosen, setChosen] = useState<{ tab: string; over: string }>();
  const [added, setAdded] = useState<string[]>([]);
  const [error, setError] = useState<unknown>();
  const pageFailure = usePageTabFailure(ticketKey);
  const known = browser.tabs ?? [{ id: browser.id, url: browser.url, title: '' }];
  const serverActive = browser.active ?? browser.id;

  const tabs: BrowserTab[] = [
    ...known,
    ...added
      .filter((id) => !known.some((tab) => tab.id === id))
      .map((id) => ({ id, url: '', title: '' })),
  ];

  const active =
    chosen && chosen.over === serverActive && tabs.some((tab) => tab.id === chosen.tab)
      ? chosen.tab
      : serverActive;

  const settle = (request: Promise<unknown>) => {
    setError(undefined);
    clearPageTabFailure(ticketKey);
    void request.catch((error: unknown) => setError(error)).finally(() => refreshDashboard(client));
  };

  const drop = (tab: string) => setAdded((current) => current.filter((id) => id !== tab));

  return {
    tabs,
    active,
    error: error ?? pageFailure,
    select: (tab: string) => {
      setChosen({ tab, over: serverActive });
      settle(
        changeDesktopTab(ticketKey, { action: 'select', tab }).catch((error: unknown) => {
          setChosen((current) => (current?.tab === tab ? undefined : current));
          throw error;
        }),
      );
    },
    add: () => {
      const tab = openDesktopTab(ticketKey, browser.id, viewHandlers(client));

      setAdded((current) => [...current, tab]);
      setChosen({ tab, over: serverActive });
      settle(
        registerDesktopTab(ticketKey, tab).catch((error: unknown) => {
          drop(tab);
          throw error;
        }),
      );
    },
    close: (tab: string) => {
      // A tab added here stays added until closed, or it would come back once the backend drops it.
      drop(tab);

      // One the backend doesn't know yet only needs its view back.
      if (!known.some((item) => item.id === tab)) {
        forgetDesktopTab(ticketKey, tab);

        return;
      }

      settle(changeDesktopTab(ticketKey, { action: 'close', tab }));
    },
  };
};
