import { PANE_REFUSAL_STATUS } from '@visor/shared/browser/browser-pane-refusal';
import { PANE_OPERATIONS } from '@visor/shared/browser/browser-pane-relay';
import type { PaneOperation } from '@visor/shared/browser/browser-pane-relay';
import { objectKeys } from '@visor/shared/object-keys';
import { Hono } from 'hono';
import type * as z from 'zod/mini';

import { jsonBody, noQuery } from '~/lib/http/middleware.server';
import { linked } from '~/server/link/middleware';
import type { LinkedEnv } from '~/server/link/middleware';

import type { LentPanes } from './host';

const BODY_LIMIT = Math.max(...Object.values(PANE_OPERATIONS).map((operation) => operation.limit));

export const createPaneLinkedRoutes = (
  lent: Pick<LentPanes, 'serve'>,
  link: Parameters<typeof linked>[0],
) => {
  const app = new Hono<LinkedEnv>()
    .use('*', noQuery('Linked pane operations take no URL parameters.'))
    .use('*', linked(link, BODY_LIMIT));

  const post = <O extends PaneOperation>(operation: O) => {
    const { suffix, limit } = PANE_OPERATIONS[operation];
    const request: (typeof PANE_OPERATIONS)[O]['request'] = PANE_OPERATIONS[operation].request;

    app.post(suffix, jsonBody(request, { limit }), async (c) => {
      const caller = { url: c.var.caller.url, signer: c.var.caller.key };

      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- jsonBody parsed it with this operation's schema, but Hono's validated-data types lose the generic.
      const input = c.req.valid('json') as z.output<typeof request>;
      const answer = await lent.serve(operation, caller, input, c.req.raw.signal);

      if ('refusal' in answer) {
        return c.json(answer.refusal, PANE_REFUSAL_STATUS[answer.refusal.code]);
      }

      return c.json(answer.reply);
    });
  };

  for (const operation of objectKeys(PANE_OPERATIONS)) post(operation);

  return app;
};
