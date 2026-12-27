import { MULTIPLEX_EVENTS } from '@visor/shared/streams/multiplex';
import {
  createMultiplexHub,
  createMultiplexStream,
  StreamCloseBatchSchema,
  StreamOpenBatchSchema,
  StreamSessionParamSchema,
} from '@visor/shared/streams/multiplex-hub';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody, paramOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { eventStreamResponse, ownStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { REX_BACKLOG_BYTES } from '~/server/rex/stream';

const MAX_OPEN_BODY_BYTES = 256 * 1024;
const MAX_CLOSE_BODY_BYTES = 16 * 1024;
// oxlint-disable-next-line visor/comments -- Rex sends a terminal's size right behind its snapshot
const CHANNEL_BACKLOG_BYTES = REX_BACKLOG_BYTES + 1024 * 1024;
const BACKLOG = { channelBacklog: CHANNEL_BACKLOG_BYTES, backlog: 2 * CHANNEL_BACKLOG_BYTES };
const GONE = { error: 'That event stream has closed.' };

const ownerOf = (c: Context<ApiEnv>) => `${c.var.session.owner.id}\0${c.var.session.sessionId}`;

type DispatchStream = (request: Request, address: string) => Promise<Response>;

export const createStreamRoutes = (
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  dispatch: DispatchStream,
) => {
  const hub = createMultiplexHub();
  const sessionParam = paramOf(StreamSessionParamSchema);

  return new Hono<ApiEnv>()
    .basePath('/streams')
    .get('/', (c) => {
      const owner = ownerOf(c);
      let full = false;
      let dispose = () => {};

      const stream = createMultiplexStream(BACKLOG, (sink) => {
        const owned = ownStream(
          c.req.raw,
          hooks(c),
          () => {
            dispose();
            sink.close();
          },
          () => {
            sink.send(MULTIPLEX_EVENTS.ping, '');
          },
        );

        if (owned.closed()) {
          return () => {};
        }

        const session = hub.openSession(owner, sink);

        if (!session) {
          full = true;
          owned.close();

          return () => {};
        }

        dispose = session.dispose;

        return owned.close;
      });

      if (full) {
        return c.json({ error: 'Too many event streams are open.' }, 503);
      }

      return eventStreamResponse(stream);
    })
    .post(
      '/:id/open',
      sessionParam,
      jsonBody(StreamOpenBatchSchema, {
        message: 'Provide event stream channels to open.',
        limit: MAX_OPEN_BODY_BYTES,
      }),
      (c) => {
        const rejected = hub.openChannels({
          id: c.req.valid('param').id,
          owner: ownerOf(c),
          channels: c.req.valid('json').channels,
          baseUrl: c.req.url,
          headers: c.req.raw.headers,
          dispatch: (request) => dispatch(request, c.env.address),
        });

        return rejected ? c.json({ ok: true, rejected }) : c.json(GONE, 410);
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
