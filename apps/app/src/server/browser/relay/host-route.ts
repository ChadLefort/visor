import { PANE_REFUSAL_STATUS } from '@visor/shared/browser-pane-refusal';
import { PANE_OPERATIONS, type PaneOperation } from '@visor/shared/browser-pane-relay';
import { Hono } from 'hono';
import type * as z from 'zod/mini';

import { jsonBody, noQuery, type PublicEnv } from '@/lib/http/middleware.server';

import type { PaneAnswer, PaneHandlers } from './host';

const UNKNOWN = { error: 'Unknown linked instance.' };

const post = <S extends z.core.$ZodType<object>>(
  app: Hono<PublicEnv>,
  contract: { suffix: string; request: S; limit: number },
  handle: (
    headers: Headers,
    input: z.output<S>,
    signal: AbortSignal,
  ) => Promise<PaneAnswer<PaneOperation> | undefined>,
) =>
  app.post(contract.suffix, jsonBody(contract.request, { limit: contract.limit }), async (c) => {
    const answer = await handle(c.req.raw.headers, c.req.valid('json'), c.req.raw.signal);

    if (!answer) return c.json(UNKNOWN, 401);

    if ('refusal' in answer)
      return c.json(answer.refusal, PANE_REFUSAL_STATUS[answer.refusal.code]);

    return c.json(answer.reply);
  });

/** A linked instance's calls on this computer's browser pane; the table is the allowlist. */
export const createPaneLinkedRoutes = (
  host: PaneHandlers,
  authorized: (headers: Headers) => boolean,
) => {
  const app = new Hono<PublicEnv>()
    .use('*', noQuery('Linked pane operations take no URL parameters.'))
    .use('*', async (c, next) => {
      if (!authorized(c.req.raw.headers)) return c.json(UNKNOWN, 401);

      await next();
    });

  post(app, PANE_OPERATIONS.open, host.open);
  post(app, PANE_OPERATIONS.state, host.state);
  post(app, PANE_OPERATIONS.tab, host.tab);
  post(app, PANE_OPERATIONS.close, host.close);
  post(app, PANE_OPERATIONS.list, host.list);
  post(app, PANE_OPERATIONS.navigate, host.navigate);
  post(app, PANE_OPERATIONS.snapshot, host.snapshot);
  post(app, PANE_OPERATIONS.screenshot, host.screenshot);
  post(app, PANE_OPERATIONS.click, host.click);
  post(app, PANE_OPERATIONS.type, host.type);

  return app;
};
