import type { QueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { setSidePaneOpen } from '~/web/runs/side-panes/state';

import { changeDesktopTab, registerDesktopTab, viewHandlers } from './tabs';
import { desktopBrowserId, desktopBrowserView, openDesktopTab } from './views';

export type BrowserTarget = {
  key: string;
  browser?: Ticket['browser'];
};

const openExternally = (url: string) => {
  window.open(url, '_blank', 'noopener,noreferrer');
};

const toastFailure = (error: unknown, url: string) => {
  toast.error("Couldn't open the browser", {
    error,
    action: { label: 'Open in browser', onPress: () => openExternally(url) },
  });
};

const runBrowserRequest = (client: QueryClient, url: string, request: Promise<unknown>) =>
  request
    .catch((error: unknown) => toastFailure(error, url))
    .finally(() => refreshDashboard(client));

type OpenInDesktopBrowserOptions = {
  target: BrowserTarget;
  url: string;
  client: QueryClient;
  sameTab?: (tabUrl: string) => boolean;
  onReveal?: () => void;
};

export const openInDesktopBrowser = ({
  target: { key, browser },
  url,
  client,
  sameTab = (tabUrl) => tabUrl === url,
  onReveal,
}: OpenInDesktopBrowserOptions) => {
  onReveal?.();
  setSidePaneOpen('browser', key, true);

  if (!browser) {
    return runBrowserRequest(
      client,
      url,
      call(conversation['open-browser'].$post({ ...keyed(key), json: { url } })),
    );
  }

  const tabs = browser.tabs ?? [{ id: browser.id, url: browser.url, title: '' }];
  const active = browser.active ?? browser.id;
  const existing = tabs.find((tab) => tab.url === url || sameTab(tab.url));

  if (existing) {
    return existing.id === active
      ? Promise.resolve()
      : runBrowserRequest(
          client,
          url,
          changeDesktopTab(key, { action: 'select', tab: existing.id }),
        );
  }

  const activeTab = tabs.find((tab) => tab.id === active);
  const activeView = !activeTab?.url ? desktopBrowserView(key, active) : undefined;

  if (activeView) {
    activeView.loadURL(url);

    return Promise.resolve();
  }

  if (!desktopBrowserId(key)) {
    openExternally(url);

    return Promise.resolve();
  }

  const tab = openDesktopTab(key, browser.id, viewHandlers(client));

  return runBrowserRequest(client, url, registerDesktopTab(key, tab, url));
};
