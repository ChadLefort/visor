import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

import { getLogger } from '@logtape/logtape';
import type { AgentPaneActivity } from '@visor/shared/notifications/push';
import {
  REX_EVENTS,
  RexActionSchema,
  RexBlockIdSchema,
  RexNewSessionSchema,
  rexPaneKey,
  RexRespondSchema,
  RexSessionIdSchema,
  RexStreamQuerySchema,
} from '@visor/shared/rex/rex';
import type {
  RexAction,
  RexNewSession,
  RexRespond,
  RexSessionsEvent,
  RexStatus,
  RexStatusEvent,
  RexStreamQuery,
} from '@visor/shared/rex/rex';
import {
  TERMINAL_CHAT_EVENTS,
  TerminalChatKeyStepsSchema,
  TerminalChatStreamQuerySchema,
} from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatKeyStep,
  TerminalChatSent,
  TerminalChatStreamQuery,
} from '@visor/shared/terminal/terminal-chat';
import { TerminalInputSchema, TerminalSizeSchema } from '@visor/shared/terminal/terminals';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { NAMED_PING, ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import type { KnownDirectory } from '~/server/code/directories';
import { createSerial } from '~/server/runtime/serialize';
import { paneComposer } from '~/server/terminal-chat/agent-skills';
import type { TerminalChatService } from '~/server/terminal-chat/service';
import { TypingError } from '~/server/terminal-chat/typing';
import type { AgentLaunch, AgentLauncher } from '~/server/terminals/agents';

import type { RexBridge, RexPaneInfo } from './bridge';
import { rexFailure } from './control';
import { typeIntoRexPane } from './pane-typing';
import { respondToRexPane } from './respond';
import type { RexPart } from './stream';

const logger = getLogger(['visor', 'rex']);

// Rex terminal snapshots carry full scrollback (up to 64 MiB), much larger than Visor's own shells.
const MAX_BACKLOG_BYTES = 32 * 1024 * 1024;
const MAX_STATUS_BACKLOG_BYTES = 64 * 1024;
const MAX_CHAT_BACKLOG_BYTES = 4 * 1024 * 1024;

const gzipAsync = promisify(gzip);

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

const event = async (
  part: RexPart,
  packing: RexStreamQuery['snapshot'],
): Promise<[string, string]> => {
  switch (part.type) {
    case 'snapshot':
      return [
        REX_EVENTS.snapshot,
        base64(packing === 'gzip' ? await gzipAsync(part.bytes) : part.bytes),
      ];
    case 'data':
      return [REX_EVENTS.data, base64(part.bytes)];
    case 'resize':
      return [REX_EVENTS.resize, JSON.stringify({ cols: part.cols, rows: part.rows })];
    case 'exit':
      return [REX_EVENTS.exit, JSON.stringify({ code: part.code ?? null })];
  }
};

const rexEvents = (
  rex: RexBridge,
  request: Request,
  { session, block }: { session: string; block: string },
  { snapshot }: RexStreamQuery,
  hooks: StreamHooks,
) =>
  ownedEventStream(
    request,
    hooks,
    { backlog: MAX_BACKLOG_BYTES, namedPing: NAMED_PING },
    ({ send, close }) => {
      const inTurn = createSerial();

      const pass = (part: RexPart) =>
        inTurn(async () => {
          send(...(await event(part, snapshot)));

          if (part.type === 'exit') close();
        }).catch(close);

      return rex.follow(session, block, {
        part: (part) => void pass(part),
        ended: () => void pass({ type: 'exit', code: undefined }),
      });
    },
  );

const statusEvents = (rex: RexBridge, request: Request, hooks: StreamHooks) =>
  ownedEventStream(
    request,
    hooks,
    { backlog: MAX_STATUS_BACKLOG_BYTES, namedPing: NAMED_PING },
    ({ send, close }) =>
      rex.watch({
        status: (block, status) =>
          send(REX_EVENTS.status, JSON.stringify({ block, status } satisfies RexStatusEvent)),
        sessions: (session) =>
          send(REX_EVENTS.sessions, JSON.stringify({ session } satisfies RexSessionsEvent)),
        ended: close,
      }),
  );

const rexFailed = (c: Context<ApiEnv>, error: unknown) =>
  error instanceof TypingError
    ? c.json({ error: error.message }, 409)
    : c.json({ error: rexFailure(error).message }, 502);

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

const act = async (c: Context<ApiEnv>, uses: Uses, session: string, action: RexAction) => {
  if (action.action === 'new-agent') {
    return withAgent(c, uses, action, (launch) => {
      if (!launch) throw new Error('Missing agent launch details.');

      return uses.rex.newAgent(session, action.block, launch);
    });
  }

  try {
    return c.json(await uses.rex.act(session, action));
  } catch (error) {
    return rexFailed(c, error);
  }
};

const rexChatEvents = (
  rex: RexBridge,
  terminalChat: TerminalChatService,
  request: Request,
  { session, block }: { session: string; block: string },
  info: RexPaneInfo,
  query: TerminalChatStreamQuery,
  hooks: StreamHooks,
) =>
  ownedEventStream(
    request,
    hooks,
    { backlog: MAX_CHAT_BACKLOG_BYTES, namedPing: NAMED_PING },
    ({ send }) => {
      let currentStatus: RexStatus = info.status;
      const closeChat = rex.openChat(session, block);

      const stop = terminalChat.followPane(
        {
          paneKey: rexPaneKey(session, block),
          program: info.program,
          cwd: info.cwd,
          pid: info.pid,
          status: () => currentStatus,
          readScreen: () =>
            rex
              .screen(session, block)
              .then((screen) => screen.vt)
              .catch(() => undefined),
          subscribeStatus: (cb) =>
            rex.watch({
              status: (changedBlock, nextStatus) => {
                if (changedBlock !== block) return;

                currentStatus = nextStatus;
                cb(nextStatus);
              },
              ended: () => {},
            }),
          ...query,
        },
        (snapshot) => send(TERMINAL_CHAT_EVENTS.snapshot, JSON.stringify(snapshot)),
      );

      return () => {
        stop();
        closeChat();
      };
    },
  );

const handleRexChatEvents = async (
  c: Context<ApiEnv>,
  rex: RexBridge,
  terminalChat: TerminalChatService,
  target: { session: string; block: string },
  query: TerminalChatStreamQuery,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) => {
  try {
    const info = await rex.paneInfo(target.session, target.block);

    return rexChatEvents(rex, terminalChat, c.req.raw, target, info, query, hooks(c));
  } catch (error) {
    return rexFailed(c, error);
  }
};

const handleRexRespond = async (
  c: Context<ApiEnv>,
  rex: RexBridge,
  terminalChat: TerminalChatService,
  target: { session: string; block: string },
  action: RexRespond,
) => {
  try {
    return c.json(await respondToRexPane(rex, terminalChat, target, action));
  } catch (error) {
    return rexFailed(c, error);
  }
};

const handleRexInput = async (c: Context<ApiEnv>, typing: () => Promise<unknown>) => {
  try {
    await typing();
  } catch (error) {
    logger.warn('Typing into a Rex terminal failed: {reason}', {
      reason: error instanceof TypingError ? error.message : rexFailure(error).message,
    });

    return rexFailed(c, error);
  }

  return c.json({ ok: true });
};

const handleRexKeys = (
  c: Context<ApiEnv>,
  rex: RexBridge,
  terminalChat: TerminalChatService,
  { steps, message }: { steps: TerminalChatKeyStep[]; message?: TerminalChatSent },
) => {
  const session = c.req.param('session') ?? '';
  const block = c.req.param('block') ?? '';

  return handleRexInput(c, () =>
    typeIntoRexPane(rex, terminalChat, { session, block }, steps, message),
  );
};

const handleRexSendNow = (
  c: Context<ApiEnv>,
  rex: RexBridge,
  terminalChat: TerminalChatService,
) => {
  const session = c.req.param('session') ?? '';
  const block = c.req.param('block') ?? '';

  return handleRexInput(c, () =>
    rex.withPane(session, block, (pane) =>
      terminalChat.sendNow({
        paneKey: rexPaneKey(session, block),
        write: pane.write,
        program: pane.program,
      }),
    ),
  );
};

const handleRexComposer = async (c: Context<ApiEnv>, rex: RexBridge, known: KnownDirectory) => {
  try {
    const { program, cwd } = await rex.paneInfo(
      c.req.param('session') ?? '',
      c.req.param('block') ?? '',
    );

    return c.json(await paneComposer(program, cwd, known));
  } catch (error) {
    return rexFailed(c, error);
  }
};

const createBlockRoutes = (
  rex: RexBridge,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  terminalChat: TerminalChatService,
  known: KnownDirectory,
) =>
  new Hono<ApiEnv>()
    .use('/:session/:block/*', async (c, next) => {
      const valid =
        RexSessionIdSchema.safeParse(c.req.param('session')).success &&
        RexBlockIdSchema.safeParse(c.req.param('block')).success;

      if (!valid) return c.json({ error: 'Unknown Rex terminal.' }, 400);

      await next();
    })
    .get('/:session/:block/events', queryOf(RexStreamQuerySchema), (c) =>
      rexEvents(
        rex,
        c.req.raw,
        { session: c.req.param('session'), block: c.req.param('block') },
        c.req.valid('query'),
        hooks(c),
      ),
    )
    .get('/:session/:block/chat/events', queryOf(TerminalChatStreamQuerySchema), (c) =>
      handleRexChatEvents(
        c,
        rex,
        terminalChat,
        { session: c.req.param('session'), block: c.req.param('block') },
        c.req.valid('query'),
        hooks,
      ),
    )
    .post('/:session/:block/chat/send-now', (c) => handleRexSendNow(c, rex, terminalChat))
    .get('/:session/:block/composer', (c) => handleRexComposer(c, rex, known))
    .get('/:session/:block/screen', async (c) => {
      try {
        return c.json(await rex.screen(c.req.param('session'), c.req.param('block')));
      } catch (error) {
        return rexFailed(c, error);
      }
    })
    .post(
      '/:session/:block/input',
      jsonBody(TerminalInputSchema, { message: 'Terminal input is text.' }),
      (c) =>
        handleRexInput(c, () =>
          rex.write(c.req.param('session'), c.req.param('block'), c.req.valid('json').data),
        ),
    )
    .post(
      '/:session/:block/keys',
      jsonBody(TerminalChatKeyStepsSchema, { message: "Those aren't keys to type." }),
      (c) => handleRexKeys(c, rex, terminalChat, c.req.valid('json')),
    )
    .post(
      '/:session/:block/respond',
      jsonBody(RexRespondSchema, { message: "That isn't a Rex response." }),
      (c) =>
        handleRexRespond(
          c,
          rex,
          terminalChat,
          { session: c.req.param('session'), block: c.req.param('block') },
          c.req.valid('json'),
        ),
    )
    .post(
      '/:session/:block/fit',
      jsonBody(TerminalSizeSchema, { message: 'Terminal size is out of range.' }),
      (c) => {
        rex.fit(c.req.param('session'), c.req.param('block'), c.req.valid('json'));

        return c.json({ ok: true });
      },
    );

export const createRexRoutes = (
  rex: RexBridge,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  agents: AgentLauncher,
  terminalChat: TerminalChatService,
  known: KnownDirectory,
  agentPanes: () => AgentPaneActivity[] | undefined,
) =>
  new Hono<ApiEnv>()
    .basePath('/rex')
    .use('/sessions/:session/*', async (c, next) => {
      if (!RexSessionIdSchema.safeParse(c.req.param('session')).success) {
        return c.json({ error: 'Unknown Rex session.' }, 400);
      }

      await next();
    })
    .get('/sessions', async (c) => c.json(await rex.sessions()))
    .get('/activity', (c) => c.json(agentPanes() ?? []))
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
    .route('/blocks', createBlockRoutes(rex, hooks, terminalChat, known));

export type RexApp = ReturnType<typeof createRexRoutes>;
