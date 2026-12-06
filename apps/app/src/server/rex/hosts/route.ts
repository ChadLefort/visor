import { RexActionSchema } from '@visor/shared/rex/rex';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod/mini';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createRexBridgeRoutes, sessionCheck, withRex } from '~/server/rex/bridge-route';
import type { StreamHooksOf } from '~/server/rex/bridge-route';

import type { RexHosts } from './registry';

const HOST_ID = /^host:[0-9a-f-]{36}$/;

const NO_AGENTS = "Agents don't start on a Rex host without Visor.";

// oxlint-disable-next-line visor/comments
/**
 * The Rex hosts in this Visor's Rex, and under each the routes that only ask Rex itself. Chat,
 * composer, keys, replies and agent launches match a pane to this machine's transcripts, skills,
 * directories and binaries, so they stay with this machine's Rex.
 */
export const createRexHostRoutes = (hosts: RexHosts, hooks: StreamHooksOf) => {
  const rexOf = async (c: Context<ApiEnv>) => {
    const id = c.req.param('host') ?? '';
    const rex = HOST_ID.test(id) ? await hosts.bridge(id) : undefined;

    return rex ?? c.json({ error: 'Unknown Rex host.' }, 404);
  };

  return new Hono<ApiEnv>()
    .basePath('/rex/hosts')
    .get('/', async (c) => c.json({ hosts: await hosts.list() }))
    .route('/:host', createRexBridgeRoutes(rexOf, hooks))
    .post('/:host/sessions', jsonBody(z.strictObject({}), { message: NO_AGENTS }), (c) =>
      withRex(c, rexOf, async (rex) => c.json(await rex.create())),
    )
    .post(
      '/:host/sessions/:session/actions',
      sessionCheck,
      jsonBody(RexActionSchema, { message: "That isn't a Rex action." }),
      async (c) => {
        const action = c.req.valid('json');

        if (action.action === 'new-agent') return c.json({ error: NO_AGENTS }, 400);

        return withRex(c, rexOf, async (rex) =>
          c.json(await rex.act(c.req.param('session'), action)),
        );
      },
    );
};
