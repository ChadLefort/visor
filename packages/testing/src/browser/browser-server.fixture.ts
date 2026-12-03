import { join, normalize } from 'node:path';

import { MULTIPLEX_STREAM_PATH } from '@visor/shared/streams/multiplex';
import {
  createMultiplexHub,
  StreamCloseBatchSchema,
  StreamOpenBatchSchema,
} from '@visor/shared/streams/multiplex-hub';
import type { Server } from 'bun';
import * as z from 'zod/mini';

import { buildsDirectory } from './browser-builds.fixture';
import type { Built } from './browser-builds.fixture';

export const pageHtml = ({ script, styles }: Built, withStyles: boolean) =>
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title>',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    ...(withStyles ? styles : []).map((style) => `<link rel="stylesheet" href="/build/${style}">`),
    `</head><body><div id="root"></div><script type="module" src="/build/${script}"></script>`,
    '</body></html>',
  ].join('');

export type HandleRequest = (
  request: Request,
) => Response | undefined | Promise<Response | undefined>;

const encoder = new TextEncoder();
const FIXTURE_OWNER = 'fixture';
const MULTIPLEX_CONTROL = /^\/api\/streams\/([0-9a-f-]{36})\/(open|close)$/;

const openMultiplexStream = (hub: ReturnType<typeof createMultiplexHub>, request: Request) => {
  let dispose = () => {};
  let stop = () => {};
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (text: string) => {
        if (!closed) controller.enqueue(encoder.encode(text));
      };

      const session = hub.openSession(FIXTURE_OWNER, {
        send: (event, data) => write(`event: ${event}\ndata: ${data}\n\n`),
        closed: () => closed,
      });

      const ping = session ? setInterval(() => write('event: ping\ndata:\n\n'), 5000) : undefined;

      stop = () => {
        if (closed) return;

        closed = true;
        clearInterval(ping);
        request.signal.removeEventListener('abort', stop);
        dispose();

        try {
          controller.close();
        } catch {
          // Already closed when the browser disconnected.
        }
      };

      if (!session) {
        stop();

        return;
      }

      dispose = session.dispose;
      request.signal.addEventListener('abort', stop, { once: true });
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
    },
  });
};

const handleMultiplex = async (
  hub: ReturnType<typeof createMultiplexHub>,
  request: Request,
  pathname: string,
  answer: (request: Request) => Promise<Response>,
) => {
  if (request.method === 'GET' && pathname === MULTIPLEX_STREAM_PATH) {
    return openMultiplexStream(hub, request);
  }

  const match = request.method === 'POST' ? MULTIPLEX_CONTROL.exec(pathname) : null;

  if (!match) return undefined;

  const [, id = '', action] = match;
  const body: unknown = await request.json().catch(() => null);

  if (action === 'open') {
    const parsed = z.safeParse(StreamOpenBatchSchema, body);

    if (!parsed.success) return Response.json({ error: 'Invalid channels.' }, { status: 400 });

    const result = hub.openChannels({
      id,
      owner: FIXTURE_OWNER,
      channels: parsed.data.channels,
      baseUrl: request.url,
      headers: request.headers,
      dispatch: answer,
    });

    if (result === 'gone') return Response.json({ error: 'Stream closed.' }, { status: 410 });

    return result === 'ok'
      ? Response.json({ ok: true })
      : Response.json({ error: 'Invalid stream request.' }, { status: 400 });
  }

  const parsed = z.safeParse(StreamCloseBatchSchema, body);

  if (!parsed.success) return Response.json({ error: 'Invalid channel IDs.' }, { status: 400 });

  return hub.closeChannels(id, FIXTURE_OWNER, parsed.data.ids)
    ? Response.json({ ok: true })
    : Response.json({ error: 'Stream closed.' }, { status: 410 });
};

export const startFixtureServer = () => {
  const files = join(buildsDirectory(), 'files');
  const state: { html: string; handlers: HandleRequest[] } = { html: '', handlers: [] };
  const hub = createMultiplexHub();

  const answer = async (request: Request) => {
    for (const handle of state.handlers.toReversed()) {
      const response = await handle(request);

      if (response) return response;
    }

    return Response.json({ error: 'No fake answers this stream' }, { status: 404 });
  };

  const server: Server<undefined> = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    // An open stream stays open as long as the test keeps it.
    idleTimeout: 0,
    fetch: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname.startsWith('/build/')) {
        const file = Bun.file(join(files, normalize(pathname.slice('/build/'.length))));

        return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 });
      }

      const multiplexed = await handleMultiplex(hub, request, pathname, answer);

      if (multiplexed) return multiplexed;

      if (pathname.startsWith('/api/')) return answer(request);

      return new Response(state.html, { headers: { 'content-type': 'text/html' } });
    },
  });

  return {
    server,
    show: (html: string) => {
      state.html = html;
    },
    close: () => hub.closeAll(),
    handlers: state.handlers,
  };
};
