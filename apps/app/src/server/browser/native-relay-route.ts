import {
  BROWSER_RELAY_COMMAND,
  BROWSER_RELAY_EVENT_BYTES,
  BROWSER_RELAY_REPLY_BYTES,
  BROWSER_RELAY_ROUTES,
  BrowserRelayHostSchema,
} from '@visor/shared/browser/native-browser-relay';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { parseBody, readBodyBytes } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { hostEventStream } from '~/lib/http/session-hosts.server';

import type { BrowserRelay } from './native-relay';

const COMMAND_BACKLOG = 256 * 1024;

export const createBrowserRelayRoutes = (
  relay: BrowserRelay,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) =>
  new Hono<ApiEnv>()
    .get(BROWSER_RELAY_ROUTES.events, (c) =>
      hostEventStream(c, hooks(c), {
        hosts: relay,
        schema: BrowserRelayHostSchema,
        event: BROWSER_RELAY_COMMAND,
        backlog: COMMAND_BACKLOG,
        invalid: 'Provide a valid browser host.',
        full: 'Too many browser hosts are connected.',
      }),
    )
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
