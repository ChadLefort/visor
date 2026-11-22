import { PANE_REFUSAL_STATUS } from '@visor/shared/browser-pane-refusal';
import { PANE_OPERATIONS, type PaneOperation } from '@visor/shared/browser-pane-relay';
import { Hono } from 'hono';
import type * as z from 'zod/mini';

import { jsonBody, noQuery, type PublicEnv } from '@/lib/http/middleware.server';
import { linked, UNKNOWN_INSTANCE } from '@/server/link/middleware';
import type { LinkService } from '@/server/link/service';

import type { LentPanes } from './host';

type Link = Parameters<typeof linked>[0] & Pick<LinkService, 'keyedCaller'>;

/** A linked instance's calls on this computer's browser pane; the table is the allowlist. */
export const createPaneLinkedRoutes = (lent: Pick<LentPanes, 'serve'>, link: Link) => {
  const app = new Hono<PublicEnv>()
    .use('*', noQuery('Linked pane operations take no URL parameters.'))
    .use('*', linked(link));

  const post = <O extends PaneOperation>(operation: O) => {
    const { suffix, limit } = PANE_OPERATIONS[operation];
    const request: (typeof PANE_OPERATIONS)[O]['request'] = PANE_OPERATIONS[operation].request;

    app.post(suffix, jsonBody(request, { limit }), async (c) => {
      const caller = link.keyedCaller(c.req.raw.headers);

      if (!caller) return c.json(UNKNOWN_INSTANCE, 401);

      // jsonBody parsed it with this operation's schema, which the generic loses.
      const input = c.req.valid('json') as z.output<typeof request>;
      const answer = await lent.serve(operation, caller, input, c.req.raw.signal);

      if ('refusal' in answer)
        return c.json(answer.refusal, PANE_REFUSAL_STATUS[answer.refusal.code]);

      return c.json(answer.reply);
    });
  };

  for (const operation of Object.keys(PANE_OPERATIONS) as PaneOperation[]) post(operation);

  return app;
};
