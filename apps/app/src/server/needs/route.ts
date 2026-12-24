import { NEEDS_EVENT, NeedsQuerySchema } from '@visor/shared/needs-you/needs-you-rows';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import { Hono } from 'hono';

import { queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { viewStream } from '~/lib/http/view-stream.server';
import type { ViewStreams } from '~/lib/http/view-stream.server';
import { createPromiseCache } from '~/server/cache/promises';

import type { NeedsService } from './service';

export type NeedsStreamContext = ViewStreams & {
  commits: () => number;
  wake: (woken: () => void) => () => void;
  watch: (changed: () => void) => () => void;
  authenticated: (request: Request) => Promise<boolean>;
  finish: (request: Request) => (() => void) | undefined;
};

// About one tick, so every page and phone in one time zone reads once between them.
const SHARED_READ_MS = 750;

type NeedsReader = Pick<NeedsService, 'read'>;

const needsEvents = (
  needs: NeedsReader,
  { commits, wake, watch, authenticated, finish, ...streams }: NeedsStreamContext,
) => {
  const reads = createPromiseCache<string, Needs>({ ttlMs: SHARED_READ_MS, maxEntries: 8 });

  return (request: Request, timeZone: string | undefined) => {
    const finished = finish(request);

    return viewStream(streams, request, {
      event: NEEDS_EVENT,
      value: () => reads.read(`${commits()}:${timeZone ?? ''}`, () => needs.read(timeZone)),
      authorized: () => authenticated(request),
      gapMs: 750,
      commits,
      wake,
      watch,
      onClose: () => finished?.(),
    });
  };
};

export const createNeedsRoutes = (needs: NeedsReader, stream: NeedsStreamContext) => {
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
