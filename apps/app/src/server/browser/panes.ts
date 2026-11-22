import type { BrowserTabInput } from '@visor/shared/conversation';
import { WorkflowControlError } from '@visor/shared/responses';

import { PaneRefusedError } from '@/server/link/pane';

import { type DesktopBrowsers, PaneMissing } from './desktop';
import type { RelayedPanes } from './relay/client';
import { ownerMessage } from './relay/refusal-messages';

/** How long linked computers get to answer a refresh, past any one state call's own deadline. */
const RELAYED_REFRESH_MS = 15_000;

/** How long this instance's own pane gets to appear; one on another computer takes its contract's. */
const OWN_OPEN_MS = 20_000;

/** How long this instance's own panes get to answer a refresh. */
const OWN_REFRESH_MS = 2000;

const paneRefused = (error: unknown): never => {
  if (!(error instanceof PaneMissing || error instanceof PaneRefusedError)) throw error;

  throw new WorkflowControlError('unavailable', ownerMessage(error.refusal));
};

/**
 * Each chat's browser pane: in this instance's own window, or on a linked computer whose window
 * shows this instance.
 */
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
    open: async (conversation: string) => {
      if (elsewhere(conversation)) {
        await linked.open(conversation, undefined).catch(paneRefused);

        return;
      }

      if (!own.available())
        throw new WorkflowControlError('unavailable', 'The browser pane needs the desktop app.');

      await own.open(conversation, undefined, AbortSignal.timeout(OWN_OPEN_MS));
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
    /**
     * Picks up what the owner did in the panes. Linked computers answer in the background, so a
     * sleeping one never holds a read up; the board shows what they last said.
     */
    refresh: async () => {
      void linked.refresh(AbortSignal.timeout(RELAYED_REFRESH_MS));
      await own.refresh(AbortSignal.timeout(OWN_REFRESH_MS));
    },
    connect: (window: 'own' | { paneHost: string }) =>
      window === 'own' ? own.connect() : linked.connect(window.paneHost),
  };
};

export type ChatPanes = ReturnType<typeof createChatPanes>;
