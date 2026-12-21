import {
  BROWSER_RELAY_COMMAND,
  BROWSER_RELAY_EVENT_BYTES,
  BROWSER_RELAY_REPLY_BYTES,
  BROWSER_RELAY_ROUTES,
  BrowserRelayHostSchema,
} from '@visor/shared/browser/native-browser-relay';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod/mini';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json, ownedEventStream, parseBody, readBodyBytes } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

import type { BrowserRelay } from './native-relay';

const COMMAND_BACKLOG = 256 * 1024;

const PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

export const createBrowserRelayRoutes = (
  relay: BrowserRelay,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) =>
  new Hono<ApiEnv>()
    .get(BROWSER_RELAY_ROUTES.events, (c) => {
      const asked = z.safeParse(BrowserRelayHostSchema, c.req.query());

      if (!asked.success) return json(400, { error: 'Provide a valid browser host.' });

      const { host } = asked.data;
      const session = c.var.session.sessionId;

      if (!relay.admits(host, session)) {
        return json(409, { error: 'Too many browser hosts are connected.' });
      }

      return ownedEventStream(
        c.req.raw,
        hooks(c),
        { backlog: COMMAND_BACKLOG, ping: PING },
        (events) => {
          const stop = relay.open({
            id: host,
            session,
            end: events.close,
            send: (command) => {
              events.send(BROWSER_RELAY_COMMAND, JSON.stringify(command));

              return !events.closed();
            },
          });

          events.write(PING);

          return stop;
        },
      );
    })
    .post(BROWSER_RELAY_ROUTES.reply, async (c) => {
      const bytes = await readBodyBytes(c.req.raw, BROWSER_RELAY_REPLY_BYTES);
      const parsed = parseBody(bytes);

      relay.reply(c.var.session.sessionId, parsed, bytes.byteLength);

      return c.json({ ok: true } as const);
    })
    .post(
      BROWSER_RELAY_ROUTES.event,
      parsedBody((input) => input, BROWSER_RELAY_EVENT_BYTES),
      (c) => {
        relay.event(c.var.session.sessionId, c.req.valid('json'));

        return c.json({ ok: true } as const);
      },
    );
