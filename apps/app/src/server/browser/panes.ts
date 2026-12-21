import type { BrowserTabInput } from '@visor/shared/chats/conversation';
import { RequestError } from '@visor/shared/responses';
import type { DashboardWindow } from '@visor/shared/streams/transport';

import { PaneRefusedError } from '~/server/link/pane';

import { PaneMissing } from './desktop';
import type { DesktopBrowsers } from './desktop';
import type { RelayedPanes } from './relay/client';
import { ownerMessage } from './relay/refusal-messages';

const RELAYED_REFRESH_MS = 15_000;

const OWN_OPEN_MS = 20_000;

const OWN_REFRESH_MS = 2000;

const paneRefused = (error: unknown): never => {
  if (!(error instanceof PaneMissing || error instanceof PaneRefusedError)) throw error;

  throw new RequestError('unavailable', ownerMessage(error.refusal));
};

export const createChatPanes = (own: DesktopBrowsers, linked: RelayedPanes) => {
  // A chat's pane goes to another computer when it's already there, or when this instance has no
  // window of its own.
  const hostOf = (conversation: string) =>
    own.available() && !linked.placed(conversation) ? undefined : linked.placement(conversation);

  const elsewhere = (conversation: string) => hostOf(conversation) !== undefined;

  return {
    get: (conversation: string) => own.get(conversation) ?? linked.get(conversation),
    available: () => own.available() || linked.available(),
    elsewhere,
    place: (conversation: string) => {
      const host = hostOf(conversation);

      return host && linked.forChat(conversation, host);
    },
    open: async (conversation: string, url?: string) => {
      if (elsewhere(conversation)) {
        await linked.open(conversation, url).catch(paneRefused);

        return;
      }

      if (!own.available()) {
        throw new RequestError('unavailable', 'The browser pane needs the desktop app.');
      }

      await own.open(conversation, url, AbortSignal.timeout(OWN_OPEN_MS));
    },
    changeTab: async (conversation: string, change: BrowserTabInput, signal: AbortSignal) => {
      if (elsewhere(conversation)) {
        await linked.changeTab(conversation, change, signal).catch(paneRefused);

        return;
      }

      await own.changeTab(conversation, change, signal);
    },
    stop: async (conversation: string) => {
      own.stop(conversation);
      await linked.stop(conversation);
    },
    refresh: async () => {
      void linked.refresh(AbortSignal.timeout(RELAYED_REFRESH_MS));
      await own.refresh(AbortSignal.timeout(OWN_REFRESH_MS));
    },
    connect: (window: DashboardWindow) => {
      if (window === 'own') return own.connect();

      if ('debugPort' in window) return own.connect(`http://127.0.0.1:${window.debugPort}`);

      return linked.connect(window.paneHost);
    },
  };
};

export type ChatPanes = ReturnType<typeof createChatPanes>;
