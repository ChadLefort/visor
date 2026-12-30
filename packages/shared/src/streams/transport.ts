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
  terminalHarness: 'terminal-harness',
  foreground: 'foreground',
  settingsChanged: 'settings-changed',
} as const;

/**
 * A ping that keeps a quiet stream open and tells the page it's still alive. Bun, and so the LAN
 * sharing proxy, drops a request that sends nothing for 10 seconds, so it comes well before that.
 */
export const SSE_PING_MS = 5000;
export const SSE_STALE_MS = 15_000;
export const SSE_BACKOFF_FIRST_MS = 1000;
export const SSE_BACKOFF_MAX_MS = 30_000;

export const backoffDelay = (attempt: number) =>
  Math.min(SSE_BACKOFF_MAX_MS, SSE_BACKOFF_FIRST_MS * 2 ** attempt);

export const VIEW_STREAMS = {
  dashboard: { event: SSE_EVENTS.dashboard, notice: SSE_EVENTS.pairingsChanged },
  snapshot: { event: SSE_EVENTS.snapshot, notice: SSE_EVENTS.controlChanged },
} as const;

export const dashboardEventsPath = (ownWindow = false) =>
  ownWindow ? '/api/events?desktop=1' : '/api/events';

export const DashboardEventsQuerySchema = z.object({
  desktop: z.catch(z.optional(z.literal('1')), undefined),
});
