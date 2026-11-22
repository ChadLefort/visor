import { toast } from '@visor/ui/toast';

import { switchHome } from '@/web/instances/useInstances';
import {
  setSidePaneOpen,
  type SidePaneVisibility,
  useSidePaneOpen,
} from '@/web/runs/side-panes/state';
import { useTicketAction } from '@/web/runs/ticket-actions';
import { windowInstance } from '@/web/shared/desktop-bridge';

import { LEND_PANE_SETTING, thisComputer } from './this-computer';

const visibilityLabel = (open: boolean, shown: boolean) => {
  if (!open) return 'Open browser';

  return shown ? 'Hide browser' : 'Show browser';
};

export const hideBrowser = (ticketKey: string) => setSidePaneOpen('browser', ticketKey, false);

/**
 * Whether the ticket's browser shows. Hiding keeps its page, sign-ins and scroll, since the view
 * lives on offscreen; only the pane's Close starts the next one fresh. Either stays put away, even
 * after the agent opens a page in it, until the owner shows or opens it again.
 */
export const useBrowserVisibility = (
  ticketKey: string,
  browser?: { id: string },
): SidePaneVisibility => {
  // A pane on another computer can be refused there, and the server says why.
  const action = useTicketAction(ticketKey, { toastFailures: true });
  const open = useSidePaneOpen('browser', ticketKey) !== false;
  const shown = Boolean(browser) && open;

  return {
    shown,
    pending: action.isPending,
    label: visibilityLabel(Boolean(browser), shown),
    toggle: () => {
      setSidePaneOpen('browser', ticketKey, !shown);

      if (!browser) action.mutate({ action: 'open-browser' });
    },
  };
};

/**
 * The globe on another instance's page while this computer doesn't lend it the pane: it says so,
 * and opens the switch in this computer's Settings.
 */
export const LEND_PANE: SidePaneVisibility = {
  shown: false,
  label: 'Open browser',
  toggle: () => {
    const instance = windowInstance()?.name ?? location.host;

    toast.info(`${instance} can't use ${thisComputer()}'s browser pane yet.`, {
      action: {
        label: 'Open Settings',
        onPress: () => void switchHome(`/settings/browser?setting=${LEND_PANE_SETTING}`),
      },
    });
  },
};
