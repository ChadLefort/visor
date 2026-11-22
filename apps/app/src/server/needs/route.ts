import { type Needs, NEEDS_EVENT, NeedsQuerySchema } from '@visor/shared/needs-you-rows';
import { Hono } from 'hono';

import { type ApiEnv, queryOf } from '@/lib/http/middleware.server';
import { viewStream, type ViewStreams } from '@/lib/http/view-stream.server';
import { createPromiseCache } from '@/server/cache/promises';

import type { NeedsService } from './service';

/** What Needs you's stream needs from the API. */
export type NeedsStreamContext = ViewStreams & {
  /** The commit count that moves whenever the dashboard may have changed. */
  commits: () => number;
  /** Whether a stream's request still has a session; checked before each send. */
  authenticated: (request: Request) => Promise<boolean>;
  /** Releases a request's admission once its stream ends. */
  finish: (request: Request) => (() => void) | undefined;
};

// About one tick, so every page and phone in one time zone reads once between them.
const SHARED_READ_MS = 750;

/**
 * Needs you as server-sent events: read again once the dashboard commits, and every few seconds
 * for what comes with the clock, linked instances, GitHub and Jira, which answer from their own
 * caches. Only a change is sent.
 */
const needsEvents = (
  needs: NeedsService,
  { commits, authenticated, finish, ...streams }: NeedsStreamContext,
) => {
  const reads = createPromiseCache<string, Needs>({ ttlMs: SHARED_READ_MS, maxEntries: 8 });

  return (request: Request, timeZone: string | undefined) => {
    const finished = finish(request);

    return viewStream(streams, request, {
      event: NEEDS_EVENT,
      value: () => reads.read(`${commits()}:${timeZone ?? ''}`, () => needs.read(timeZone)),
      authorized: () => authenticated(request),
      intervalMs: 750,
      commits,
      onClose: () => finished?.(),
    });
  };
};

/** Needs you, as the sidebar lists it, for the web app and the iPhone app alike, and as it changes. */
export const createNeedsRoutes = (needs: NeedsService, stream: NeedsStreamContext) => {
  const events = needsEvents(needs, stream);

  return new Hono<ApiEnv>()
    .get('/needs', queryOf(NeedsQuerySchema), async (c) =>
      c.json(await needs.read(c.req.valid('query').timeZone)),
    )
    .get('/needs/events', queryOf(NeedsQuerySchema), (c) =>
      events(c.req.raw, c.req.valid('query').timeZone),
    );
};

export type NeedsApp = ReturnType<typeof createNeedsRoutes>;
