import { Hono } from 'hono';

import { requestContext } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { TICKET } from '~/server/conversations/paths';

import type { TicketLinks } from './ticket-links';

export const createTicketLinkRoutes = (links: TicketLinks) =>
  new Hono<ApiEnv>().get(`${TICKET}/links`, async (c) =>
    c.json(await links(c.req.param('key'), requestContext(c))),
  );
