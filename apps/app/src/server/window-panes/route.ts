import {
  PANE_HOST_COMMAND,
  PANE_HOST_ROUTES,
  PaneHostSchema,
  PANES_RESULT_BYTES,
} from '@visor/shared/panes/window-panes';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod/mini';

import { jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json, ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

import type { PaneHosts } from './hosts';

const COMMAND_BACKLOG = 64 * 1024;

// oxlint-disable-next-line visor/comments -- LiveStream drops an SSE stream that sends no named event for 15 seconds
const PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

export const createPaneHostRoutes = (
  hosts: PaneHosts,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) =>
  new Hono<ApiEnv>()
    .get(PANE_HOST_ROUTES.events, (c) => {
      const asked = z.safeParse(PaneHostSchema, c.req.query());

      if (!asked.success) return json(400, { error: 'Provide a valid Mac window.' });

      const { host } = asked.data;
      const session = c.var.session.sessionId;

      if (!hosts.admits(host, session)) {
        return json(409, { error: 'Too many Mac windows are connected.' });
      }

      return ownedEventStream(
        c.req.raw,
        hooks(c),
        { backlog: COMMAND_BACKLOG, ping: PING },
        (events) => {
          const stop = hosts.open({
            id: host,
            session,
            end: events.close,
            send: (command) => {
              events.send(PANE_HOST_COMMAND, JSON.stringify(command));

              return !events.closed();
            },
          });

          events.write(PING);

          return stop;
        },
      );
    })
    .post(PANE_HOST_ROUTES.active, jsonBody(PaneHostSchema, { limit: 256 }), (c) => {
      hosts.active(c.var.session.sessionId, c.req.valid('json').host);

      return c.json({ ok: true } as const);
    })
    .post(
      PANE_HOST_ROUTES.result,
      parsedBody((input) => input, PANES_RESULT_BYTES),
      (c) => {
        hosts.result(c.var.session.sessionId, c.req.valid('json'));

        return c.json({ ok: true } as const);
      },
    );
