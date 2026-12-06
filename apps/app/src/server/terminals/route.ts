import { CODE_TERMINAL } from '@visor/shared/code/code';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import {
  TERMINAL_CHAT_EVENTS,
  TerminalChatKeyStepsSchema,
} from '@visor/shared/terminal/terminal-chat';
import {
  AGENT_TERMINAL,
  StartAgentSchema,
  TerminalInputSchema,
  TerminalSizeSchema,
} from '@visor/shared/terminal/terminals';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json, ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import type { KnownDirectory } from '~/server/code/directories';
import { homeDirectory } from '~/server/runtime/home';
import { paneComposer } from '~/server/terminal-chat/agent-skills';
import { createTerminalChatService, parseChatStreamQuery } from '~/server/terminal-chat/service';
import type { TerminalChatService, TerminalChatStreamQuery } from '~/server/terminal-chat/service';
import type { AgentLauncher } from '~/server/terminals/agents';
import type { Terminals } from '~/server/terminals/sessions';

const MAX_BACKLOG_BYTES = 1024 * 1024;
const MAX_CHAT_BACKLOG_BYTES = 4 * 1024 * 1024;

// Named, because the page reopens a stream it hears nothing from.
const PAGE_PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

type TerminalDirectories = {
  code: { terminalDirectory: (terminal: string) => Promise<string | undefined> };
  conversations: { workingDirectory: (key: string) => Promise<string> };
  agents: Pick<AgentLauncher, 'installed' | 'start'>;
};

const kindOf = (id: string) => {
  if (id === 'home') return 'home';

  if (AGENT_TERMINAL.test(id)) return 'agent';

  if (CODE_TERMINAL.test(id)) return 'code';

  return isTaskKey(id) ? 'conversation' : undefined;
};

const directory = async (
  { code, conversations }: TerminalDirectories,
  id: string,
  terminals: Terminals,
) => {
  switch (kindOf(id)) {
    case 'home':
      return homeDirectory();
    case 'agent':
      return terminals.folder(id);
    case 'code':
      return code.terminalDirectory(id);
    case 'conversation':
      return conversations.workingDirectory(id);
    default:
      return undefined;
  }
};

const unknownTerminal = { error: 'Unknown terminal.' };

export const terminalEvents = (
  terminals: Terminals,
  request: Request,
  id: string,
  hooks: StreamHooks,
) => {
  if (terminals.folder(id) === undefined) {
    return json(404, unknownTerminal);
  }

  // Something like `yes` on a slow phone would otherwise pile up in memory without end.
  return ownedEventStream(request, hooks, { backlog: MAX_BACKLOG_BYTES }, ({ send, close }) =>
    terminals.subscribe(id, {
      data: (text) => send(SSE_EVENTS.data, JSON.stringify(text)),
      exit: () => {
        send(SSE_EVENTS.exit, '{}');
        close();
      },
    }),
  );
};

const TERMINAL = '/:id/:action{open|events|input|keys|resize|close}';
const TERMINAL_CHAT = '/:id/chat/*';
const sized = jsonBody(TerminalSizeSchema, { message: 'Terminal size is out of range.' });

const terminalChatEvents = (
  terminalChat: TerminalChatService,
  terminals: Terminals,
  request: Request,
  id: string,
  {
    cwd,
    program,
    pid,
    sessionId,
    agentId,
    limit,
  }: { cwd?: string; program: string; pid?: number } & TerminalChatStreamQuery,
  hooks: StreamHooks,
) =>
  ownedEventStream(
    request,
    hooks,
    { backlog: MAX_CHAT_BACKLOG_BYTES, ping: PAGE_PING },
    ({ send }) =>
      terminalChat.followPane(
        {
          paneKey: `terminal:${id}`,
          program,
          cwd,
          pid,
          readScreen: () => terminals.replay(id),
          sessionId,
          agentId,
          limit,
        },
        (snapshot) => send(TERMINAL_CHAT_EVENTS.snapshot, JSON.stringify(snapshot)),
      ),
  );

const guardKnownId = async (c: Context<ApiEnv>, next: () => Promise<void>) => {
  const id = c.req.param('id');

  if (!id || !kindOf(id)) return json(400, unknownTerminal);

  await next();
};

const terminalComposer = async (
  c: Context<ApiEnv>,
  terminals: Terminals,
  known: KnownDirectory,
) => {
  const id = c.req.param('id') ?? '';
  const active = await terminals.foreground(id);

  return c.json(
    await paneComposer(active?.program ?? '', active?.cwd ?? terminals.folder(id), known),
  );
};

const terminalSendNow = async (
  c: Context<ApiEnv>,
  terminals: Terminals,
  terminalChat: TerminalChatService,
) => {
  const id = c.req.param('id') ?? '';

  await terminalChat.sendNow({
    paneKey: `terminal:${id}`,
    write: (data) => terminals.write(id, data),
    program: async () => (await terminals.foreground(id))?.program ?? '',
  });

  return c.json({ ok: true });
};

export const createTerminalRoutes = (
  directories: TerminalDirectories,
  terminals: Terminals,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  terminalChat: TerminalChatService = createTerminalChatService(),
  known: KnownDirectory = async () => false,
) =>
  new Hono<ApiEnv>()
    .basePath('/terminals')
    .get('/agents', (c) => c.json({ agents: directories.agents.installed() }))
    .post(
      '/agents',
      jsonBody(StartAgentSchema, { message: "That isn't an agent to start." }),
      async (c) => {
        const started = await directories.agents.start(terminals, c.req.valid('json'));

        return 'error' in started ? c.json(started, 400) : c.json(started);
      },
    )
    .use(TERMINAL, guardKnownId)
    .use(TERMINAL_CHAT, guardKnownId)
    .get('/:id/chat/events', async (c) => {
      const parsed = parseChatStreamQuery(c.req.url);

      if (!parsed.ok) return c.json({ error: parsed.error }, 400);

      const id = c.req.param('id');
      const active = await terminals.foreground(id);

      const cwd =
        active?.cwd ?? terminals.folder(id) ?? (await directory(directories, id, terminals));

      return terminalChatEvents(
        terminalChat,
        terminals,
        c.req.raw,
        id,
        {
          cwd,
          program: active?.program ?? '',
          pid: active?.pid,
          ...parsed.query,
        },
        hooks(c),
      );
    })
    .post('/:id/chat/send-now', (c) => terminalSendNow(c, terminals, terminalChat))
    .get('/:id/composer', (c) => terminalComposer(c, terminals, known))
    .get('/:id/events', (c) => terminalEvents(terminals, c.req.raw, c.req.param('id'), hooks(c)))
    .post('/:id/close', (c) => {
      terminals.close(c.req.param('id'));

      return c.json({ ok: true });
    })
    .post(
      '/:id/input',
      jsonBody(TerminalInputSchema, { message: 'Terminal input is text.' }),
      (c) => {
        terminals.write(c.req.param('id'), c.req.valid('json').data);

        return c.json({ ok: true });
      },
    )
    .post(
      '/:id/keys',
      jsonBody(TerminalChatKeyStepsSchema, { message: "Those aren't keys to type." }),
      async (c) => {
        const id = c.req.param('id');
        const { steps, message } = c.req.valid('json');

        await terminalChat.typeMessage(
          { paneKey: `terminal:${id}`, write: (data) => terminals.write(id, data) },
          steps,
          message,
        );

        return c.json({ ok: true });
      },
    )
    .post('/:id/resize', sized, (c) => {
      terminals.resize(c.req.param('id'), c.req.valid('json'));

      return c.json({ ok: true });
    })
    .post('/:id/open', sized, async (c) => {
      const id = c.req.param('id');
      const cwd = await directory(directories, id, terminals);

      if (!cwd) return c.json(unknownTerminal, 400);

      return c.json({ ok: true, folder: terminals.open(id, cwd, c.req.valid('json')) });
    });

export type TerminalsApp = ReturnType<typeof createTerminalRoutes>;
