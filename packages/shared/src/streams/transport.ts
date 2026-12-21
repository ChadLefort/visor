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

export const SSE_STALE_MS = 15_000;
export const SSE_BACKOFF_FIRST_MS = 1000;
export const SSE_BACKOFF_MAX_MS = 30_000;

export const backoffDelay = (attempt: number) =>
  Math.min(SSE_BACKOFF_MAX_MS, SSE_BACKOFF_FIRST_MS * 2 ** attempt);

export const VIEW_STREAMS = {
  dashboard: { event: SSE_EVENTS.dashboard, notice: SSE_EVENTS.pairingsChanged },
  snapshot: { event: SSE_EVENTS.snapshot, notice: SSE_EVENTS.controlChanged },
} as const;

export type DashboardWindow = 'own' | { debugPort: number } | { paneHost: string };

export const dashboardEventsPath = (window?: DashboardWindow) => {
  if (window === undefined) return '/api/events';

  if (window === 'own') return '/api/events?desktop=1';

  if ('debugPort' in window) {
    return `/api/events?${new URLSearchParams({ desktop: '1', debugPort: String(window.debugPort) })}`;
  }

  return `/api/events?${new URLSearchParams({ paneHost: window.paneHost })}`;
};

// Checked as written, since the address must match a linked member's exactly.
const PaneHostSchema = z.string().check(
  z.maxLength(2048),
  z.refine((value) => URL.canParse(value)),
);

const DebugPortSchema = z.pipe(
  z.pipe(
    z.string().check(z.regex(/^\d{4,5}$/)),
    z.transform((value) => Number(value)),
  ),
  z.number().check(z.int(), z.gte(1024), z.lte(65535)),
);

/**
 * The stream's window, which never fails the request. A window that names its computer badly is
 * still not this instance's own, so it names no window at all.
 */
export const DashboardEventsQuerySchema = z.pipe(
  z.object({
    desktop: z.catch(z.optional(z.literal('1')), undefined),
    debugPort: z.optional(z.unknown()),
    paneHost: z.optional(z.unknown()),
  }),
  z.transform(({ desktop, debugPort, paneHost }): DashboardWindow | undefined => {
    if (paneHost === undefined) {
      if (!desktop) return undefined;

      if (debugPort !== undefined) {
        const parsed = DebugPortSchema.safeParse(debugPort);

        if (parsed.success) return { debugPort: parsed.data };
      }

      return 'own';
    }

    const named = PaneHostSchema.safeParse(paneHost);

    return named.success ? { paneHost: named.data } : undefined;
  }),
);
