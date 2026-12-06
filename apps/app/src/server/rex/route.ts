import type { AgentPaneActivity } from '@visor/shared/notifications/push';
import {
  RexActionSchema,
  RexNewSessionSchema,
  rexPaneKey,
  RexRespondSchema,
} from '@visor/shared/rex/rex';
import type { RexAction, RexNewSession, RexRespond, RexStatus } from '@visor/shared/rex/rex';
import {
  TERMINAL_CHAT_EVENTS,
  TerminalChatKeyStepsSchema,
} from '@visor/shared/terminal/terminal-chat';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import type { KnownDirectory } from '~/server/code/directories';
import { paneComposer } from '~/server/terminal-chat/agent-skills';
import { createTerminalChatService, parseChatStreamQuery } from '~/server/terminal-chat/service';
import type { TerminalChatService, TerminalChatStreamQuery } from '~/server/terminal-chat/service';
import type { AgentLaunch, AgentLauncher } from '~/server/terminals/agents';
import { writeKeySteps } from '~/server/terminals/key-steps';

import type { RexBridge, RexPaneInfo } from './bridge';
import { blockCheck, createRexBridgeRoutes, PING, rexFailed, sessionCheck } from './bridge-route';
import type { StreamHooksOf } from './bridge-route';
import { respondToRexPane } from './respond';

const MAX_CHAT_BACKLOG_BYTES = 4 * 1024 * 1024;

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
    { backlog: MAX_CHAT_BACKLOG_BYTES, namedPing: PING },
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
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) => {
  const parsed = parseChatStreamQuery(c.req.url);

  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  try {
    const info = await rex.paneInfo(target.session, target.block);

    return rexChatEvents(rex, terminalChat, c.req.raw, target, info, parsed.query, hooks(c));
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
    return rexFailed(c, error);
  }

  return c.json({ ok: true });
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

const createLocalBlockRoutes = (
  rex: RexBridge,
  hooks: StreamHooksOf,
  terminalChat: TerminalChatService,
  known: KnownDirectory,
) =>
  new Hono<ApiEnv>()
    .get('/:session/:block/chat/events', blockCheck, (c) =>
      handleRexChatEvents(
        c,
        rex,
        terminalChat,
        { session: c.req.param('session'), block: c.req.param('block') },
        hooks,
      ),
    )
    .get('/:session/:block/composer', blockCheck, (c) => handleRexComposer(c, rex, known))
    .post(
      '/:session/:block/keys',
      blockCheck,
      jsonBody(TerminalChatKeyStepsSchema, { message: "Those aren't keys to type." }),
      (c) => {
        const { session, block } = c.req.param();
        const { steps, message } = c.req.valid('json');

        return handleRexInput(c, () =>
          terminalChat.typeMessage(rexPaneKey(session, block), message, () =>
            writeKeySteps((data) => rex.write(session, block, data), steps),
          ),
        );
      },
    )
    .post(
      '/:session/:block/respond',
      blockCheck,
      jsonBody(RexRespondSchema, { message: "That isn't a Rex response." }),
      (c) =>
        handleRexRespond(
          c,
          rex,
          terminalChat,
          { session: c.req.param('session'), block: c.req.param('block') },
          c.req.valid('json'),
        ),
    );

export const createRexRoutes = (
  rex: RexBridge,
  hooks: StreamHooksOf,
  agents: AgentLauncher,
  terminalChat: TerminalChatService = createTerminalChatService(),
  known: KnownDirectory = async () => false,
  agentPanes: () => AgentPaneActivity[] | undefined = () => [],
) =>
  new Hono<ApiEnv>()
    .basePath('/rex')
    .route(
      '/',
      createRexBridgeRoutes(async () => rex, hooks),
    )
    .get('/activity', (c) => c.json(agentPanes() ?? []))
    .post(
      '/sessions',
      jsonBody(RexNewSessionSchema, { message: "That isn't a new Rex session." }),
      (c) => withAgent(c, { rex, agents }, c.req.valid('json').agent, rex.create),
    )
    .post(
      '/sessions/:session/actions',
      sessionCheck,
      jsonBody(RexActionSchema, { message: "That isn't a Rex action." }),
      (c) => act(c, { rex, agents }, c.req.param('session'), c.req.valid('json')),
    )
    .route('/blocks', createLocalBlockRoutes(rex, hooks, terminalChat, known));
