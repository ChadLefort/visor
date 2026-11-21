import {
  REX_EVENTS,
  type RexAction,
  RexActionSchema,
  RexBlockIdSchema,
  RexSessionIdSchema,
} from '@visor/shared/rex';
import { TerminalInputSchema, TerminalSizeSchema } from '@visor/shared/terminals';
import { type Context, Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';
import { ownedEventStream, type StreamHooks } from '@/lib/http/response.server';
import type { AgentLauncher } from '@/server/terminals/agents';

import type { Launch } from './actions';
import type { RexBridge } from './bridge';
import { RexError } from './control';
import type { RexPart } from './stream';

/**
 * Output a slow phone hasn't read yet. A Rex terminal opens with its whole scrollback in the
 * snapshot, up to Rex's 64 MiB, so this is far more than a Visor shell's replay needs.
 */
const MAX_BACKLOG_BYTES = 32 * 1024 * 1024;

const BLOCK = '/blocks/:session/:block/*';

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

const event = (part: RexPart): [string, string] => {
  switch (part.type) {
    case 'snapshot':
      return [REX_EVENTS.snapshot, base64(part.bytes)];
    case 'data':
      return [REX_EVENTS.data, base64(part.bytes)];
    case 'resize':
      return [REX_EVENTS.resize, JSON.stringify({ cols: part.cols, rows: part.rows })];
    case 'exit':
      return [REX_EVENTS.exit, JSON.stringify({ code: part.code ?? null })];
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
        send(REX_EVENTS.exit, '{}');
        close();
      },
    }),
  );

/** The Rex sessions on this machine and their terminals, for the phone. */
/** Runs an action, a new agent's tab with its agent found first, and says what to answer. */
const act = async (rex: RexBridge, agents: AgentLauncher, session: string, action: RexAction) => {
  let launch: Launch | undefined;

  if (action.action === 'new-agent') {
    const read = await agents.launch(action.agent, action.place);

    if ('error' in read) return { body: { error: read.error }, status: 400 as const };

    launch = read.launch;
  }

  try {
    return { body: await rex.act(session, action, launch), status: 200 as const };
  } catch (error) {
    return {
      body: { error: error instanceof RexError ? error.message : "Rex didn't answer." },
      status: 502 as const,
    };
  }
};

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
    .post(
      '/sessions/:session/actions',
      jsonBody(RexActionSchema, { message: "That isn't a Rex action." }),
      async (c) => {
        const done = await act(rex, agents, c.req.param('session'), c.req.valid('json'));

        return c.json(done.body, done.status);
      },
    )
    .get('/blocks/:session/:block/events', (c) =>
      rexEvents(
        rex,
        c.req.raw,
        { session: c.req.param('session'), block: c.req.param('block') },
        hooks(c),
      ),
    )
    .post(
      '/blocks/:session/:block/input',
      jsonBody(TerminalInputSchema, { message: 'Terminal input is text.' }),
      async (c) => {
        try {
          await rex.write(c.req.param('session'), c.req.param('block'), c.req.valid('json').data);
        } catch (error) {
          return c.json(
            { error: error instanceof RexError ? error.message : "Rex didn't answer." },
            502,
          );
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
