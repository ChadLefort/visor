import { REX_EVENTS, RexBlockIdSchema, RexSessionIdSchema } from '@visor/shared/rex/rex';
import type { RexProgramEvent, RexStatusEvent } from '@visor/shared/rex/rex';
import { TerminalInputSchema, TerminalSizeSchema } from '@visor/shared/terminal/terminals';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

import type { RexBridge } from './bridge';
import { rexFailure } from './control';
import type { RexPart } from './stream';

// oxlint-disable-next-line visor/comments
// Rex terminal snapshots carry full scrollback (up to 64 MiB), much larger than Visor's own shells.
const MAX_BACKLOG_BYTES = 32 * 1024 * 1024;
const MAX_STATUS_BACKLOG_BYTES = 64 * 1024;

// oxlint-disable-next-line visor/comments
// Named, because the phone treats a stream with no event for 15 seconds as dead.
export const PING = { text: 'event: ping\ndata: {}\n\n', every: 1 };

export type RexRoutesBridge = Pick<
  RexBridge,
  'sessions' | 'watch' | 'follow' | 'fit' | 'screen' | 'write' | 'create' | 'act'
>;

export type RexOf = (c: Context<ApiEnv>) => Promise<RexRoutesBridge | Response>;

export type StreamHooksOf = (c: Context<ApiEnv>) => StreamHooks;

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

const exited = (code: number | null): [string, string] => [
  REX_EVENTS.exit,
  JSON.stringify({ code }),
];

const event = (part: RexPart): [string, string] => {
  switch (part.type) {
    case 'snapshot':
      return [REX_EVENTS.snapshot, base64(part.bytes)];
    case 'data':
      return [REX_EVENTS.data, base64(part.bytes)];
    case 'resize':
      return [REX_EVENTS.resize, JSON.stringify({ cols: part.cols, rows: part.rows })];
    case 'exit':
      return exited(part.code ?? null);
  }
};

const rexEvents = (
  rex: RexRoutesBridge,
  request: Request,
  { session, block }: { session: string; block: string },
  hooks: StreamHooks,
) =>
  ownedEventStream(request, hooks, { backlog: MAX_BACKLOG_BYTES }, ({ send, close }) =>
    rex.follow(session, block, {
      part: (part) => {
        send(...event(part));

        if (part.type === 'exit') close();
      },
      ended: () => {
        send(...exited(null));
        close();
      },
    }),
  );

const statusEvents = (rex: RexRoutesBridge, request: Request, hooks: StreamHooks) =>
  ownedEventStream(
    request,
    hooks,
    { backlog: MAX_STATUS_BACKLOG_BYTES, namedPing: PING },
    ({ send, close }) =>
      rex.watch({
        status: (block, status) =>
          send(REX_EVENTS.status, JSON.stringify({ block, status } satisfies RexStatusEvent)),
        program: (block) =>
          send(REX_EVENTS.program, JSON.stringify({ block } satisfies RexProgramEvent)),
        ended: close,
      }),
  );

export const rexFailed = (c: Context<ApiEnv>, error: unknown) =>
  c.json({ error: rexFailure(error).message }, 502);

export const withRex = async (
  c: Context<ApiEnv>,
  rexOf: RexOf,
  use: (rex: RexRoutesBridge) => Response | Promise<Response>,
) => {
  try {
    const rex = await rexOf(c);

    return rex instanceof Response ? rex : await use(rex);
  } catch (error) {
    return rexFailed(c, error);
  }
};

export const sessionCheck = createMiddleware(async (c, next) => {
  if (!RexSessionIdSchema.safeParse(c.req.param('session')).success) {
    return c.json({ error: 'Unknown Rex session.' }, 400);
  }

  await next();
});

export const blockCheck = createMiddleware(async (c, next) => {
  const valid =
    RexSessionIdSchema.safeParse(c.req.param('session')).success &&
    RexBlockIdSchema.safeParse(c.req.param('block')).success;

  if (!valid) return c.json({ error: 'Unknown Rex terminal.' }, 400);

  await next();
});

const target = (c: Context<ApiEnv>) => ({
  session: c.req.param('session') ?? '',
  block: c.req.param('block') ?? '',
});

export const createRexBridgeRoutes = (rexOf: RexOf, hooks: StreamHooksOf) =>
  new Hono<ApiEnv>()
    .get('/sessions', (c) => withRex(c, rexOf, async (rex) => c.json(await rex.sessions())))
    .get('/events', (c) => withRex(c, rexOf, (rex) => statusEvents(rex, c.req.raw, hooks(c))))
    .get('/blocks/:session/:block/events', blockCheck, (c) =>
      withRex(c, rexOf, (rex) => rexEvents(rex, c.req.raw, target(c), hooks(c))),
    )
    .get('/blocks/:session/:block/screen', blockCheck, (c) =>
      withRex(c, rexOf, async (rex) =>
        c.json(await rex.screen(target(c).session, target(c).block)),
      ),
    )
    .post(
      '/blocks/:session/:block/input',
      blockCheck,
      jsonBody(TerminalInputSchema, { message: 'Terminal input is text.' }),
      (c) =>
        withRex(c, rexOf, async (rex) => {
          await rex.write(target(c).session, target(c).block, c.req.valid('json').data);

          return c.json({ ok: true });
        }),
    )
    .post(
      '/blocks/:session/:block/fit',
      blockCheck,
      jsonBody(TerminalSizeSchema, { message: 'Terminal size is out of range.' }),
      (c) =>
        withRex(c, rexOf, (rex) => {
          rex.fit(target(c).session, target(c).block, c.req.valid('json'));

          return c.json({ ok: true });
        }),
    );
