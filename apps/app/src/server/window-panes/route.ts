import {
  PANE_HOST_COMMAND,
  PANE_HOST_ROUTES,
  PaneHostSchema,
  PANES_RESULT_BYTES,
} from '@visor/shared/panes/window-panes';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { hostEventStream } from '~/lib/http/session-hosts.server';

import type { PaneHosts } from './hosts';

const COMMAND_BACKLOG = 64 * 1024;

export const createPaneHostRoutes = (
  hosts: PaneHosts,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) =>
  new Hono<ApiEnv>()
    .get(PANE_HOST_ROUTES.events, (c) =>
      hostEventStream(c, hooks(c), {
        hosts,
        schema: PaneHostSchema,
        event: PANE_HOST_COMMAND,
        backlog: COMMAND_BACKLOG,
        invalid: 'Provide a valid Mac window.',
        full: 'Too many Mac windows are connected.',
      }),
    )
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
