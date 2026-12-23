import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { knownKey, TICKET } from '~/server/conversations/paths';

import type { VmVisors } from './service';

export const createVmChatRoutes = (visors: Pick<VmVisors, 'startAgain'>) =>
  new Hono<ApiEnv>().post(`${TICKET}/start-again`, knownKey, async (c) => {
    await visors.startAgain(c.req.param('key'));

    return c.json({ ok: true as const });
  });
