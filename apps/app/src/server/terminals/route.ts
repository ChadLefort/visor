import { CODE_TERMINAL } from '@visor/shared/code/code';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import {
  chatHarnessForProgram,
  chatHarnessInfo,
  TERMINAL_CHAT_EVENTS,
  TerminalChatKeyStepsSchema,
  type TerminalChatStatus,
} from '@visor/shared/terminal-chat';
import {
  AGENT_TERMINAL,
  StartAgentSchema,
  TerminalInputSchema,
  TerminalSizeSchema,
} from '@visor/shared/terminals';
import { SSE_EVENTS } from '@visor/shared/transport';
import { type Context, Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';
import { json, ownedEventStream, type StreamHooks } from '@/lib/http/response.server';
import { homeDirectory } from '@/server/runtime/home';
import {
  createTerminalChatService,
  parseChatStreamQuery,
  type TerminalChatService,
} from '@/server/terminal-chat/service';
import type { AgentLauncher } from '@/server/terminals/agents';
import { writeKeySteps } from '@/server/terminals/key-steps';
import { foregroundProcess, type Terminals } from '@/server/terminals/sessions';

/** Output a slow client hasn't read yet; past this the stream ends and the client reconnects. */
const MAX_BACKLOG_BYTES = 1024 * 1024;
const MAX_CHAT_BACKLOG_BYTES = 4 * 1024 * 1024;

// Named, because the page reopens a stream it hears nothing from.
const PAGE_PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

/** Where Code and conversation terminals start, as those features decide. */
type TerminalFolders = {
  code: { terminalFolder: (terminal: string) => Promise<string | undefined> };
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
  { code, conversations }: TerminalFolders,
  id: string,
  terminals: Terminals,
) => {
  switch (kindOf(id)) {
    case 'home':
      return homeDirectory();
    case 'agent':
      return terminals.folder(id);
    case 'code':
      return code.terminalFolder(id);
    case 'conversation':
      return conversations.workingDirectory(id);
    default:
      return undefined;
  }
};

/** A terminal's output as it comes, until it exits, the page stops reading or falls behind. */
export const terminalEvents = (
  terminals: Terminals,
  request: Request,
  id: string,
  hooks: StreamHooks,
) =>
  // Something like `yes` on a slow phone would otherwise pile up in memory without end.
  ownedEventStream(request, hooks, { backlog: MAX_BACKLOG_BYTES }, ({ send, close }) =>
    terminals.subscribe(id, {
      data: (text) => send(SSE_EVENTS.data, JSON.stringify(text)),
      exit: () => {
        send(SSE_EVENTS.exit, '{}');
        close();
      },
    }),
  );

const TERMINAL = '/:id/:action{open|events|input|keys|resize|close}';
const TERMINAL_CHAT = '/:id/chat/*';
const unknownTerminal = { error: 'Unknown terminal.' };
const sized = jsonBody(TerminalSizeSchema, { message: 'Terminal size is out of range.' });

type ProcessDetector = (
  pid: number,
) => Promise<{ pid: number; program: string; cwd?: string } | undefined>;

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
    limit,
  }: { cwd?: string; program: string; pid?: number; sessionId?: string; limit: number },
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
          limit,
        },
        (snapshot) => send(TERMINAL_CHAT_EVENTS.snapshot, JSON.stringify(snapshot)),
      ),
  );

const chatStatus = async (
  terminals: Terminals,
  detectProcess: ProcessDetector,
  id: string,
): Promise<TerminalChatStatus> => {
  const pid = terminals.pid(id);
  const active = pid ? await detectProcess(pid) : undefined;
  const harness = active ? chatHarnessForProgram(active.program) : null;

  if (!harness) return { harness: null };

  const { mark, name, interrupt } = chatHarnessInfo(harness);

  return { harness, mark, name, interrupt };
};

const guardKnownId = async (c: Context<ApiEnv>, next: () => Promise<void>) => {
  const id = c.req.param('id');

  if (!id || !kindOf(id)) return json(400, unknownTerminal);

  await next();
};

/** The home, Code and conversation terminals: opened, typed in, resized, closed and streamed. */
export const createTerminalRoutes = (
  folders: TerminalFolders,
  terminals: Terminals,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  terminalChat: TerminalChatService = createTerminalChatService(),
  detectProcess: ProcessDetector = foregroundProcess,
) =>
  new Hono<ApiEnv>()
    .basePath('/terminals')
    .get('/agents', (c) => c.json({ agents: folders.agents.installed() }))
    // A new shell that starts an agent: the phone then opens it by its id, as it opens any shell.
    .post(
      '/agents',
      jsonBody(StartAgentSchema, { message: "That isn't an agent to start." }),
      async (c) => {
        const started = await folders.agents.start(terminals, c.req.valid('json'));

        return 'error' in started ? c.json(started, 400) : c.json(started);
      },
    )
    .use(TERMINAL, guardKnownId)
    .use(TERMINAL_CHAT, guardKnownId)
    .get('/:id/chat/status', async (c) =>
      c.json(await chatStatus(terminals, detectProcess, c.req.param('id'))),
    )
    .get('/:id/chat/events', async (c) => {
      const parsed = parseChatStreamQuery(c.req.url);

      if (!parsed.ok) return c.json({ error: parsed.error }, 400);

      const id = c.req.param('id');
      const pid = terminals.pid(id);
      const active = pid ? await detectProcess(pid) : undefined;
      const cwd = active?.cwd ?? terminals.folder(id) ?? (await directory(folders, id, terminals));

      return terminalChatEvents(
        terminalChat,
        terminals,
        c.req.raw,
        id,
        {
          cwd,
          program: active?.program ?? '',
          pid: active?.pid,
          sessionId: parsed.query.sessionId,
          limit: parsed.query.limit,
        },
        hooks(c),
      );
    })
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

        await writeKeySteps((data) => terminals.write(id, data), c.req.valid('json').steps);

        return c.json({ ok: true });
      },
    )
    .post('/:id/resize', sized, (c) => {
      terminals.resize(c.req.param('id'), c.req.valid('json'));

      return c.json({ ok: true });
    })
    .post('/:id/open', sized, async (c) => {
      const id = c.req.param('id');
      const folder = await directory(folders, id, terminals);

      if (!folder) return c.json(unknownTerminal, 400);

      return c.json({ ok: true, folder: terminals.open(id, folder, c.req.valid('json')) });
    });

export type TerminalsApp = ReturnType<typeof createTerminalRoutes>;
