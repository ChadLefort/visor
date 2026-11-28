import * as z from 'zod/mini';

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
  /** A Visor shell started or left an agent CLI (`TerminalHarnessEvent`). */
  terminalHarness: 'terminal-harness',
} as const;

/** A stream that's heard nothing, not even a ping, for this long is dead even if it looks open. */
export const SSE_STALE_MS = 15_000;
export const SSE_BACKOFF_FIRST_MS = 1_000;
export const SSE_BACKOFF_MAX_MS = 30_000;

/** Each view stream's event, and the notice it sends beside it when something outside it changes. */
export const VIEW_STREAMS = {
  dashboard: { event: SSE_EVENTS.dashboard, notice: SSE_EVENTS.pairingsChanged },
  snapshot: { event: SSE_EVENTS.snapshot, notice: SSE_EVENTS.controlChanged },
} as const;

/**
 * The desktop window a dashboard stream comes from: this instance's own, whose inline browser pane
 * is then open, or another computer's showing this instance's page, named by that computer's address.
 */
export type DashboardWindow = 'own' | { paneHost: string };

export const dashboardEventsPath = (window?: DashboardWindow) => {
  if (window === undefined) return '/api/events';

  return window === 'own'
    ? '/api/events?desktop=1'
    : `/api/events?${new URLSearchParams({ paneHost: window.paneHost })}`;
};

// Checked as written, since the address must match a linked member's exactly.
const PaneHostSchema = z.string().check(z.maxLength(2048), z.refine(URL.canParse));

/**
 * The stream's window, which never fails the request. A window that names its computer badly is
 * still not this instance's own, so it names no window at all.
 */
export const DashboardEventsQuerySchema = z.pipe(
  z.object({
    desktop: z.catch(z.optional(z.literal('1')), undefined),
    paneHost: z.optional(z.unknown()),
  }),
  z.transform(({ desktop, paneHost }): DashboardWindow | undefined => {
    if (paneHost === undefined) return desktop && 'own';

    const named = PaneHostSchema.safeParse(paneHost);

    return named.success ? { paneHost: named.data } : undefined;
  }),
);
