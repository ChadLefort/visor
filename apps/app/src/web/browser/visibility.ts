import { setSidePaneOpen, useSidePaneOpen } from '~/web/runs/side-panes/state';
import type { SidePaneVisibility } from '~/web/runs/side-panes/state';
import { useTicketAction } from '~/web/runs/ticket-actions';

const visibilityLabel = (open: boolean, shown: boolean) => {
  if (!open) return 'Open browser';

  return shown ? 'Hide browser' : 'Show browser';
};

export const hideBrowser = (ticketKey: string) => setSidePaneOpen('browser', ticketKey, false);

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
