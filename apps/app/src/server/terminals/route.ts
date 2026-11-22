import { CODE_TERMINAL } from '@visor/shared/code/code';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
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
import type { AgentLauncher } from '@/server/terminals/agents';
import type { Terminals } from '@/server/terminals/sessions';

/** Output a slow client hasn't read yet; past this the stream ends and the client reconnects. */
const MAX_BACKLOG_BYTES = 1024 * 1024;

/** Where Code and conversation terminals start, as those features decide. */
type TerminalFolders = {
  code: { terminalFolder: (terminal: string) => Promise<string | undefined> };
  conversations: { workingDirectory: (key: string) => Promise<string> };
  agents: Pick<AgentLauncher, 'installed' | 'start'>;
};

/** Which kind of terminal an id names, which decides where it starts; none for one that isn't. */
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
    // An agent's terminal starts where it was asked to, and only while it runs.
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

const TERMINAL = '/:id/:action{open|events|input|resize|close}';
const unknownTerminal = { error: 'Unknown terminal.' };
const sized = jsonBody(TerminalSizeSchema, { message: 'Terminal size is out of range.' });

/** The home, Code and conversation terminals: opened, typed in, resized, closed and streamed. */
export const createTerminalRoutes = (
  folders: TerminalFolders,
  terminals: Terminals,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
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
    .use(TERMINAL, async (c, next) => {
      if (!kindOf(c.req.param('id'))) return json(400, unknownTerminal);

      await next();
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
