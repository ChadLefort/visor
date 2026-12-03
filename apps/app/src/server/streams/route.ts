import { WorkflowControlError } from '@visor/shared/responses';
import { MAX_MULTIPLEX_SESSIONS } from '@visor/shared/streams/multiplex';
import {
  createMultiplexHub,
  StreamCloseBatchSchema,
  StreamOpenBatchSchema,
  StreamSessionParamSchema,
} from '@visor/shared/streams/multiplex-hub';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody, paramOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

const MAX_BACKLOG_BYTES = 16 * 1024 * 1024;
const MAX_OPEN_BODY_BYTES = 256 * 1024;
const MAX_CLOSE_BODY_BYTES = 16 * 1024;
const PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;
const GONE = { error: 'That event stream has closed.' };

const ownerOf = (c: Context<ApiEnv>) => `${c.var.session.owner.id}\0${c.var.session.sessionId}`;

type DispatchStream = (request: Request, address: string) => Promise<Response>;

const openError = (status: 'gone' | 'invalid' | 'full', c: Context<ApiEnv>) => {
  if (status === 'gone') {
    return c.json(GONE, 410);
  }

  throw new WorkflowControlError(
    'invalid-request',
    status === 'full' ? 'Too many event streams are open.' : 'Provide an event stream path.',
  );
};

export const createStreamRoutes = (
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  dispatch: DispatchStream,
  maxSessions = MAX_MULTIPLEX_SESSIONS,
) => {
  const hub = createMultiplexHub(maxSessions);
  const sessionParam = paramOf(StreamSessionParamSchema);

  return new Hono<ApiEnv>()
    .basePath('/streams')
    .get('/', (c) => {
      const owner = ownerOf(c);
      let opened = false;

      const response = ownedEventStream(
        c.req.raw,
        hooks(c),
        { backlog: MAX_BACKLOG_BYTES, ping: PING },
        (events) => {
          const session = hub.openSession(owner, events);

          if (!session) {
            events.close();

            return () => {};
          }

          opened = true;

          return session.dispose;
        },
      );

      if (!opened) {
        return c.json({ error: 'Too many event streams are open.' }, 503);
      }

      return response;
    })
    .post(
      '/:id/open',
      sessionParam,
      jsonBody(StreamOpenBatchSchema, {
        message: 'Provide event stream channels to open.',
        limit: MAX_OPEN_BODY_BYTES,
      }),
      (c) => {
        const result = hub.openChannels({
          id: c.req.valid('param').id,
          owner: ownerOf(c),
          channels: c.req.valid('json').channels,
          baseUrl: c.req.url,
          headers: c.req.raw.headers,
          dispatch: (request) => dispatch(request, c.env.address),
        });

        return result === 'ok' ? c.json({ ok: true }) : openError(result, c);
      },
    )
    .post(
      '/:id/close',
      sessionParam,
      jsonBody(StreamCloseBatchSchema, {
        message: 'Provide event stream channel IDs to close.',
        limit: MAX_CLOSE_BODY_BYTES,
      }),
      (c) => {
        const closed = hub.closeChannels(
          c.req.valid('param').id,
          ownerOf(c),
          c.req.valid('json').ids,
        );

        return closed ? c.json({ ok: true }) : c.json(GONE, 410);
      },
    );
};
