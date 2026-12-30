import { CODE_TERMINAL } from '@visor/shared/code/code';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import {
  TERMINAL_CHAT_EVENTS,
  TerminalChatKeyStepsSchema,
  TerminalChatStreamQuerySchema,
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

const guardKnownId = async (c: Context<ApiEnv>, next: () => Promise<void>) => {
  const id = c.req.param('id');

  if (!id || !kindOf(id)) return json(400, unknownTerminal);

  await next();
};

type ChatRouteOptions = {
  directories: TerminalDirectories;
  terminals: Terminals;
  panes: ReturnType<typeof createPaneShells>;
  hooks: (c: Context<ApiEnv>) => StreamHooks;
  terminalChat: TerminalChatService;
  known: KnownDirectory;
};

const createChatRoutes = ({
  directories,
  terminals,
  panes,
  hooks,
  terminalChat,
  known,
}: ChatRouteOptions) =>
  new Hono<ApiEnv>()
    .get('/:id/chat/events', queryOf(TerminalChatStreamQuerySchema), async (c) => {
      const id = c.req.param('id');
      const active = await terminals.foreground(id);

      const cwd =
        active?.cwd ?? terminals.folder(id) ?? (await directory(directories, id, terminals, panes));

      return ownedEventStream(
        c.req.raw,
        hooks(c),
        { backlog: MAX_CHAT_BACKLOG_BYTES, ping: PAGE_PING },
        ({ send }) =>
          terminalChat.followPane(
            {
              paneKey: `terminal:${id}`,
              program: active?.program ?? '',
              cwd,
              pid: active?.pid,
              readScreen: () => terminals.replay(id),
              ...c.req.valid('query'),
            },
            (snapshot) => send(TERMINAL_CHAT_EVENTS.snapshot, JSON.stringify(snapshot)),
          ),
      );
    })
    .post('/:id/chat/send-now', async (c) => {
      const id = c.req.param('id');

      await terminalChat.sendNow({
        paneKey: `terminal:${id}`,
        write: (data) => terminals.write(id, data),
        program: async () => (await terminals.foreground(id))?.program ?? '',
      });

      return c.json({ ok: true });
    })
    .get('/:id/composer', async (c) => {
      const id = c.req.param('id');
      const active = await terminals.foreground(id);

      return c.json(
        await paneComposer(active?.program ?? '', active?.cwd ?? terminals.folder(id), known),
      );
    })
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
    );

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
      async (c) => {
        const started = await directories.agents.start(terminals, c.req.valid('json'));

        return 'error' in started ? c.json(started, 400) : c.json(started);
      },
    )
    .post(
      '/panes',
      jsonBody(StartPaneShellSchema, { message: "That isn't a place for a shell." }),
      async (c) => {
        const started = await panes.start(c.req.valid('json'));

        return 'error' in started
          ? c.json({ error: started.error }, 'status' in started ? started.status : 409)
          : c.json(started);
      },
    )
    .get('/panes', queryOf(PaneShellsQuerySchema), async (c) =>
      c.json({ shells: await panes.list(c.req.valid('query').host) }),
    )
    .use(TERMINAL, guardKnownId)
    .use(TERMINAL_CHAT, guardKnownId)
    .get('/:id/events', (c) => terminalEvents(terminals, c.req.raw, c.req.param('id'), hooks(c)))
    .post('/:id/close', (c) => {
      terminals.close(c.req.param('id'));
      panes.forget(c.req.param('id'));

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
      const cwd = await directory(directories, id, terminals, panes);

      if (!cwd) return c.json(unknownTerminal, 400);

      const command = panes.consumeCommand(id);
      const folder = terminals.open(id, cwd, c.req.valid('json'));

      if (command) terminals.write(id, `${command}\r`);

      return c.json({ ok: true, folder });
    })
    .route('/', createChatRoutes({ directories, terminals, panes, hooks, terminalChat, known }));
};

export type TerminalsApp = ReturnType<typeof createTerminalRoutes>;
