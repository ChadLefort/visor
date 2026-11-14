import {
  setSidePaneOpen,
  type SidePaneVisibility,
  useSidePaneOpen,
} from '@/web/runs/side-panes/state';
import { useTicketAction } from '@/web/runs/ticket-actions';

const visibilityLabel = (open: boolean, shown: boolean) => {
  if (!open) return 'Open browser';

  return shown ? 'Hide browser' : 'Show browser';
};

/** Puts the ticket's browser away, until the owner shows or opens it again. */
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
  const action = useTicketAction(ticketKey);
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
