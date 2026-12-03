import { toast } from '@visor/ui/toasts/toast';

import { switchHome } from '~/web/instances/useInstances';
import { setSidePaneOpen, useSidePaneOpen } from '~/web/runs/side-panes/state';
import type { SidePaneVisibility } from '~/web/runs/side-panes/state';
import { useTicketAction } from '~/web/runs/ticket-actions';
import { windowName } from '~/web/shared/desktop-bridge';

import { thisComputer } from './this-computer';

const visibilityLabel = (open: boolean, shown: boolean) => {
  if (!open) return 'Open browser';

  return shown ? 'Hide browser' : 'Show browser';
};

export const hideBrowser = (ticketKey: string) => setSidePaneOpen('browser', ticketKey, false);

/** Hiding keeps the page and sign-ins, since the view lives offscreen; only Close starts fresh. */
export const useBrowserVisibility = (
  ticketKey: string,
  browser?: { id: string },
): SidePaneVisibility => {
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

export const LEND_PANE: SidePaneVisibility = {
  shown: false,
  label: 'Open browser',
  toggle: () => {
    toast.info(`${windowName()} can't use ${thisComputer()}'s browser pane yet.`, {
      action: {
        label: 'Open Settings',
        onPress: () => void switchHome('/settings/browser?setting=linkedBrowserPane'),
      },
    });
  },
};
