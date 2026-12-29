import { API_PATHS } from '@visor/shared/api/api-paths';
import { LOCAL_LAUNCH_PATH } from '@visor/shared/auth/backend-sign-in';
import { NEEDS_EVENT } from '@visor/shared/needs-you/needs-you-rows';
import { PUSH_NOTICES_PATH } from '@visor/shared/notifications/push';
import { RequestError } from '@visor/shared/responses';
import type { ErrorCode } from '@visor/shared/responses';
import { SSE_EVENTS, VIEW_STREAMS } from '@visor/shared/streams/transport';

import { createChatBackend } from './client';

export const NO_BROWSER = 'no-browser.test';

const COOKIE = 'visor.session=fixture';

const PLAIN_CODE = {
  language: 'text',
  theme: 'dark-plus',
  background: '#1e1e1e',
  colors: [],
  lines: [],
};

type Stream = {
  send: (event: string, data: unknown) => void;
  end: () => void;
};

type Sent = { path: string; body: unknown };

const eventStream = (opened: (stream: Stream) => () => void) => {
  const encoder = new TextEncoder();
  let closed = () => {};

  return new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        closed = opened({
          send: (event, data) =>
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            ),
          end: () => controller.close(),
        });
      },
      cancel: () => closed(),
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
};

const bodyOf = async (request: Request) => {
  const name = new URL(request.url).searchParams.get('name');

  return name === null ? request.json() : { name, text: await request.text() };
};

export const fixtureBackend = (chosen: Record<string, unknown> = {}) => {
  const answers: Record<string, unknown> = { '/api/code/highlight': PLAIN_CODE, ...chosen };
  const refusals = new Map<string, { error: string; code?: ErrorCode }>();
  const claims = new Set<string>();
  const sent: Sent[] = [];
  const opened: string[] = [];
  const values = new Map<string, unknown>();
  const streams = new Map<string, { stream: Stream; revision: number }>();
  let waiting: { path: string; resolve: () => void }[] = [];

  const push = (path: string) => {
    const open = streams.get(path);
    const value = values.get(path);

    if (!open || value === undefined) return;

    if (path === '/api/events') open.stream.send(VIEW_STREAMS.dashboard.event, value);
    else if (path === API_PATHS.needsEvents) open.stream.send(NEEDS_EVENT, value);
    else open.stream.send(SSE_EVENTS.snapshot, { revision: open.revision++, value });
  };

  const connected = (path: string, stream: Stream) => {
    streams.set(path, { stream, revision: 0 });
    push(path);

    for (const { resolve } of waiting.filter((entry) => entry.path === path)) resolve();

    waiting = waiting.filter((entry) => entry.path !== path);

    return () => {
      if (streams.get(path)?.stream === stream) streams.delete(path);
    };
  };

  const launch = async (request: Request) => {
    const { claim } = await request.json();

    return claims.delete(claim)
      ? Response.json({ ok: true }, { headers: { 'Set-Cookie': `${COOKIE}; HttpOnly; Path=/` } })
      : Response.json({ error: 'Used already.' }, { status: 401 });
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: async (request) => {
      const { pathname, search } = new URL(request.url);

      if (request.headers.get('origin') !== server.url.origin) {
        return Response.json({ error: 'Wrong origin.' }, { status: 403 });
      }

      if (pathname === LOCAL_LAUNCH_PATH) return launch(request);

      if (request.headers.get('cookie') !== COOKIE || !signedIn) {
        return Response.json({ error: 'Sign in.' }, { status: 401 });
      }

      if (request.method !== 'GET') sent.push({ path: pathname, body: await bodyOf(request) });

      const refusal = refusals.get(pathname);

      if (refusal) {
        return Response.json(refusal, {
          status: refusal.code ? new RequestError(refusal.code, refusal.error).status : 409,
        });
      }

      if (pathname.endsWith('/events') || pathname === PUSH_NOTICES_PATH) {
        return eventStream((stream) => connected(pathname, stream));
      }

      const given = answers[`${request.method} ${pathname}`] ??
        answers[`${pathname}${search}`] ??
        answers[pathname] ?? { ok: true };

      const answer = typeof given === 'function' ? await given() : given;

      if (answer instanceof Response) return answer;

      return answer instanceof Blob ? new Response(answer) : Response.json(answer);
    },
  });

  let signedIn = false;
  let signIns = 0;

  const signIn = async () => {
    const claim = crypto.randomUUID();

    claims.add(claim);
    signedIn = true;
    signIns += 1;

    return { origin: server.url.origin, claim };
  };

  return {
    chats: createChatBackend(signIn, async (url) => {
      opened.push(url);

      return URL.canParse(url) && new URL(url).hostname !== NO_BROWSER;
    }),
    opened,
    signIn,
    sent,
    signIns: () => signIns,
    signOut: () => {
      signedIn = false;
    },
    show: (path: string, value: unknown) => {
      values.set(path, value);
      push(path);
    },
    send: (path: string, event: string, data: unknown) =>
      streams.get(path)?.stream.send(event, data),
    refuse: (path: string, error: string, code?: ErrorCode) => refusals.set(path, { error, code }),
    allow: (path: string) => refusals.delete(path),
    patch: (path: string, change: object) => {
      const open = streams.get(path);

      open?.stream.send(SSE_EVENTS.patch, { revision: open.revision++, ...change });
    },
    drop: (path: string) => streams.get(path)?.stream.end(),
    reopened: (path: string) =>
      new Promise<void>((resolve) => {
        waiting.push({ path, resolve });
      }),
    close: () => server.stop(true),
  };
};

export const noChats = createChatBackend(
  async () => {
    throw new Error('This fixture has no backend.');
  },
  async () => false,
);
