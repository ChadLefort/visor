import {
  REX_EVENTS,
  type RexAction,
  RexActionSchema,
  RexBlockIdSchema,
  type RexNewSession,
  RexNewSessionSchema,
  RexSessionIdSchema,
  type RexStatusEvent,
} from '@visor/shared/rex';
import { TerminalInputSchema, TerminalSizeSchema } from '@visor/shared/terminals';
import { type Context, Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';
import { ownedEventStream, type StreamHooks } from '@/lib/http/response.server';
import type { AgentLaunch, AgentLauncher } from '@/server/terminals/agents';

import type { RexBridge } from './bridge';
import { rexFailure } from './control';
import type { RexPart } from './stream';

/**
 * Output a slow phone hasn't read yet. A Rex terminal opens with its whole scrollback in the
 * snapshot, up to Rex's 64 MiB, so this is far more than a Visor shell's replay needs.
 */
const MAX_BACKLOG_BYTES = 32 * 1024 * 1024;

/** Statuses are tiny, so a phone that falls this far behind has stopped reading. */
const MAX_STATUS_BACKLOG_BYTES = 64 * 1024;

const BLOCK = '/blocks/:session/:block/*';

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

/** A Rex terminal's stream, until its program exits, the block closes or the phone stops reading. */
const rexEvents = (
  rex: RexBridge,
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

// Named, because the phone treats a stream with no event for 15 seconds as dead.
const PING = { text: 'event: ping\ndata: {}\n\n', every: 1 };

/** Each pane's status as its program changes it, until Rex goes away or the phone stops reading. */
const statusEvents = (rex: RexBridge, request: Request, hooks: StreamHooks) =>
  ownedEventStream(
    request,
    hooks,
    { backlog: MAX_STATUS_BACKLOG_BYTES, namedPing: PING },
    ({ send, close }) =>
      rex.watch({
        status: (block, status) =>
          send(REX_EVENTS.status, JSON.stringify({ block, status } satisfies RexStatusEvent)),
        ended: close,
      }),
  );

const rexFailed = (c: Context<ApiEnv>, error: unknown) =>
  c.json({ error: rexFailure(error).message }, 502);

type Uses = { rex: RexBridge; agents: AgentLauncher };

const withAgent = async (
  c: Context<ApiEnv>,
  { agents }: Uses,
  agent: RexNewSession['agent'],
  run: (launch?: AgentLaunch) => Promise<unknown>,
) => {
  const read = agent ? await agents.launch(agent.agent, agent.place) : undefined;

  if (read && 'error' in read) return c.json({ error: read.error }, 400);

  try {
    return c.json(await run(read?.launch));
  } catch (error) {
    return rexFailed(c, error);
  }
};

const act = (c: Context<ApiEnv>, uses: Uses, session: string, action: RexAction) =>
  withAgent(c, uses, action.action === 'new-agent' ? action : undefined, (launch) =>
    uses.rex.act(session, action, launch),
  );

/** The Rex sessions on this machine and their terminals, for the phone. */
export const createRexRoutes = (
  rex: RexBridge,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  agents: AgentLauncher,
) =>
  new Hono<ApiEnv>()
    .basePath('/rex')
    .use(BLOCK, async (c, next) => {
      const valid =
        RexSessionIdSchema.safeParse(c.req.param('session')).success &&
        RexBlockIdSchema.safeParse(c.req.param('block')).success;

      if (!valid) return c.json({ error: 'Unknown Rex terminal.' }, 400);

      await next();
    })
    .use('/sessions/:session/*', async (c, next) => {
      if (!RexSessionIdSchema.safeParse(c.req.param('session')).success)
        return c.json({ error: 'Unknown Rex session.' }, 400);

      await next();
    })
    .get('/sessions', async (c) => c.json(await rex.sessions()))
    .get('/events', (c) => statusEvents(rex, c.req.raw, hooks(c)))
    .post(
      '/sessions',
      jsonBody(RexNewSessionSchema, { message: "That isn't a new Rex session." }),
      (c) => withAgent(c, { rex, agents }, c.req.valid('json').agent, rex.create),
    )
    .post(
      '/sessions/:session/actions',
      jsonBody(RexActionSchema, { message: "That isn't a Rex action." }),
      (c) => act(c, { rex, agents }, c.req.param('session'), c.req.valid('json')),
    )
    .get('/blocks/:session/:block/events', (c) =>
      rexEvents(
        rex,
        c.req.raw,
        { session: c.req.param('session'), block: c.req.param('block') },
        hooks(c),
      ),
    )
    .get('/blocks/:session/:block/screen', async (c) => {
      try {
        return c.json(await rex.screen(c.req.param('session'), c.req.param('block')));
      } catch (error) {
        return rexFailed(c, error);
      }
    })
    .post(
      '/blocks/:session/:block/input',
      jsonBody(TerminalInputSchema, { message: 'Terminal input is text.' }),
      async (c) => {
        try {
          await rex.write(c.req.param('session'), c.req.param('block'), c.req.valid('json').data);
        } catch (error) {
          return rexFailed(c, error);
        }

        return c.json({ ok: true });
      },
    )
    // The phone's screen, which the pane it reads takes while it does.
    .post(
      '/blocks/:session/:block/fit',
      jsonBody(TerminalSizeSchema, { message: 'Terminal size is out of range.' }),
      (c) => {
        rex.fit(c.req.param('session'), c.req.param('block'), c.req.valid('json'));

        return c.json({ ok: true });
      },
    );
