import { CODE_TERMINAL } from '@visor/shared/code/code';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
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
import {
  AGENT_TERMINAL,
  PANE_TERMINAL,
  PaneShellsQuerySchema,
  StartAgentSchema,
  StartPaneShellSchema,
  TerminalInputSchema,
  TerminalSizeSchema,
} from '@visor/shared/terminal/terminals';
import type { StartAgent, StartPaneShell, TerminalSize } from '@visor/shared/terminal/terminals';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json, NAMED_PING, ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import type { KnownDirectory } from '~/server/code/directories';
import { homeDirectory } from '~/server/runtime/home';
import { paneComposer } from '~/server/terminal-chat/agent-skills';
import type { TerminalChatService } from '~/server/terminal-chat/service';
import type { AgentLauncher } from '~/server/terminals/agents';
import { createPaneShells } from '~/server/terminals/pane-shells';
import type { VmChatPlaces } from '~/server/terminals/pane-shells';
import type { Terminals } from '~/server/terminals/sessions';
import type { Vms } from '~/server/vms/route';

const MAX_BACKLOG_BYTES = 1024 * 1024;
const MAX_CHAT_BACKLOG_BYTES = 4 * 1024 * 1024;

// Named, because the page reopens a stream it hears nothing from.
const PAGE_PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

type TerminalDirectories = {
  code: { terminalDirectory: (terminal: string) => Promise<string | undefined> };
  conversations: { workingDirectory: (key: string) => Promise<string> };
  agents: Pick<AgentLauncher, 'installed' | 'start'>;
  vms?: Pick<Vms, 'list'>;
  vmVisors?: VmChatPlaces;
};

const kindOf = (id: string) => {
  if (id === 'home') return 'home';

  if (AGENT_TERMINAL.test(id)) return 'agent';

  if (PANE_TERMINAL.test(id)) return 'pane';

  if (CODE_TERMINAL.test(id)) return 'code';

  return isTaskKey(id) ? 'conversation' : undefined;
};

const directory = async (
  { code, conversations }: TerminalDirectories,
  id: string,
  terminals: Terminals,
  panes: ReturnType<typeof createPaneShells>,
) => {
  switch (kindOf(id)) {
    case 'home':
      return homeDirectory();
    case 'agent':
      return terminals.folder(id);
    case 'pane':
      return panes.folder(id);
    case 'code':
      return code.terminalDirectory(id);
    case 'conversation':
      return conversations.workingDirectory(id);
    default:
      return undefined;
  }
};

const unknownTerminal = { error: 'Unknown terminal.' };

const terminalEvents = (terminals: Terminals, request: Request, id: string, hooks: StreamHooks) => {
  if (terminals.folder(id) === undefined) {
    return json(404, unknownTerminal);
  }

  // Something like `yes` on a slow phone would otherwise pile up in memory without end.
  return ownedEventStream(
    request,
    hooks,
    { backlog: MAX_BACKLOG_BYTES, namedPing: NAMED_PING },
    ({ send, close }) =>
      terminals.subscribe(id, {
        data: (text) => send(SSE_EVENTS.data, JSON.stringify(text)),
        foreground: (foreground) => send(SSE_EVENTS.foreground, JSON.stringify(foreground)),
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

const startAgentTerminal = async (
  c: Context<ApiEnv>,
  agents: TerminalDirectories['agents'],
  terminals: Terminals,
  input: StartAgent,
) => {
  const started = await agents.start(terminals, input);

  return 'error' in started ? c.json(started, 400) : c.json(started);
};

const startPaneTerminal = async (
  c: Context<ApiEnv>,
  panes: ReturnType<typeof createPaneShells>,
  input: StartPaneShell,
) => {
  const started = await panes.start(input);

  return 'error' in started
    ? c.json({ error: started.error }, 'status' in started ? started.status : 409)
    : c.json(started);
};

const openChatEvents = async (
  c: Context<ApiEnv>,
  directories: TerminalDirectories,
  terminals: Terminals,
  panes: ReturnType<typeof createPaneShells>,
  terminalChat: TerminalChatService,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  query: TerminalChatStreamQuery,
) => {
  const id = c.req.param('id') ?? '';
  const active = await terminals.foreground(id);

  const cwd =
    active?.cwd ?? terminals.folder(id) ?? (await directory(directories, id, terminals, panes));

  return terminalChatEvents(
    terminalChat,
    terminals,
    c.req.raw,
    id,
    { cwd, program: active?.program ?? '', pid: active?.pid, ...query },
    hooks(c),
  );
};

const typeTerminalKeys = async (
  c: Context<ApiEnv>,
  terminals: Terminals,
  terminalChat: TerminalChatService,
  { steps, message }: { steps: readonly TerminalChatKeyStep[]; message?: TerminalChatSent },
) => {
  const id = c.req.param('id') ?? '';

  await terminalChat.typeMessage(
    { paneKey: `terminal:${id}`, write: (data) => terminals.write(id, data) },
    steps,
    message,
  );

  return c.json({ ok: true });
};

const openTerminal = async (
  c: Context<ApiEnv>,
  directories: TerminalDirectories,
  terminals: Terminals,
  panes: ReturnType<typeof createPaneShells>,
  size: TerminalSize,
) => {
  const id = c.req.param('id') ?? '';
  const cwd = await directory(directories, id, terminals, panes);

  if (!cwd) return c.json(unknownTerminal, 400);

  const command = panes.consumeCommand(id);
  const folder = terminals.open(id, cwd, size);

  if (command) terminals.write(id, `${command}\r`);

  return c.json({ ok: true, folder });
};

const closeTerminal = (
  c: Context<ApiEnv>,
  terminals: Terminals,
  panes: ReturnType<typeof createPaneShells>,
) => {
  const id = c.req.param('id') ?? '';

  terminals.close(id);
  panes.forget(id);

  return c.json({ ok: true });
};

const writeTerminalInput = (c: Context<ApiEnv>, terminals: Terminals, data: string) => {
  terminals.write(c.req.param('id') ?? '', data);

  return c.json({ ok: true });
};

const resizeTerminal = (c: Context<ApiEnv>, terminals: Terminals, size: TerminalSize) => {
  terminals.resize(c.req.param('id') ?? '', size);

  return c.json({ ok: true });
};

export const createTerminalRoutes = (
  directories: TerminalDirectories,
  terminals: Terminals,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  terminalChat: TerminalChatService,
  known: KnownDirectory,
) => {
  const vms = directories.vms;

  const panes = createPaneShells({
    terminals,
    workingDirectory: (key) => directories.conversations.workingDirectory(key),
    known,
    listVms: vms ? () => vms.list() : undefined,
    vmChats: directories.vmVisors,
  });

  return new Hono<ApiEnv>()
    .basePath('/terminals')
    .get('/agents', (c) => c.json({ agents: directories.agents.installed() }))
    .post(
      '/agents',
      jsonBody(StartAgentSchema, { message: "That isn't an agent to start." }),
      (c) => startAgentTerminal(c, directories.agents, terminals, c.req.valid('json')),
    )
    .post(
      '/panes',
      jsonBody(StartPaneShellSchema, { message: "That isn't a place for a shell." }),
      (c) => startPaneTerminal(c, panes, c.req.valid('json')),
    )
    .get('/panes', queryOf(PaneShellsQuerySchema), async (c) =>
      c.json({ shells: await panes.list(c.req.valid('query').host) }),
    )
    .use(TERMINAL, guardKnownId)
    .use(TERMINAL_CHAT, guardKnownId)
    .get('/:id/chat/events', queryOf(TerminalChatStreamQuerySchema), (c) =>
      openChatEvents(c, directories, terminals, panes, terminalChat, hooks, c.req.valid('query')),
    )
    .post('/:id/chat/send-now', (c) => terminalSendNow(c, terminals, terminalChat))
    .get('/:id/composer', (c) => terminalComposer(c, terminals, known))
    .get('/:id/events', (c) => terminalEvents(terminals, c.req.raw, c.req.param('id'), hooks(c)))
    .post('/:id/close', (c) => closeTerminal(c, terminals, panes))
    .post(
      '/:id/input',
      jsonBody(TerminalInputSchema, { message: 'Terminal input is text.' }),
      (c) => writeTerminalInput(c, terminals, c.req.valid('json').data),
    )
    .post(
      '/:id/keys',
      jsonBody(TerminalChatKeyStepsSchema, { message: "Those aren't keys to type." }),
      (c) => typeTerminalKeys(c, terminals, terminalChat, c.req.valid('json')),
    )
    .post('/:id/resize', sized, (c) => resizeTerminal(c, terminals, c.req.valid('json')))
    .post('/:id/open', sized, (c) =>
      openTerminal(c, directories, terminals, panes, c.req.valid('json')),
    );
};

export type TerminalsApp = ReturnType<typeof createTerminalRoutes>;
