export const SSE_EVENTS = {
  dashboard: 'dashboard',
  snapshot: 'snapshot',
  patch: 'patch',
  ping: 'ping',
  error: 'error',
  controlChanged: 'browser-extension-control',
  pairingsChanged: 'browser-extension-pairings',
  change: 'change',
  session: 'session',
  message: 'message',
  unavailable: 'unavailable',
  data: 'data',
  exit: 'exit',
} as const;

/** Each view stream's event, and the notice it sends beside it when something outside it changes. */
export const VIEW_STREAMS = {
  dashboard: { event: SSE_EVENTS.dashboard, notice: SSE_EVENTS.pairingsChanged },
  snapshot: { event: SSE_EVENTS.snapshot, notice: SSE_EVENTS.controlChanged },
} as const;

/**
 * The dashboard's stream; a desktop window's also tells the server its inline browser pane is open,
 * and another computer's window names that computer as `paneHost`.
 */
export const dashboardEventsPath = (desktop: boolean, paneHost?: string) => {
  if (!desktop) return '/api/events';

  return paneHost === undefined
    ? '/api/events?desktop=1'
    : `/api/events?${new URLSearchParams({ desktop: '1', paneHost })}`;
};
