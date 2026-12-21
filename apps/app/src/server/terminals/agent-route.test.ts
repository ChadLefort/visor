import { expect, test } from 'bun:test';

import { AGENT_TERMINAL, PANE_SHELLS_ROUTE, PANE_TERMINAL } from '@visor/shared/terminal/terminals';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createTerminalChatService } from '~/server/terminal-chat/service';

import { createAgentLauncher } from './agents';
import { createTerminalRoutes } from './route';
import type { Terminals } from './sessions';

const shells = () => {
  const opened: { id: string; folder: string }[] = [];
  const typed: string[] = [];

  const terminals = {
    open: (id: string, directory: string) => {
      opened.push({ id, folder: directory });

      return directory;
    },
    write: (_id: string, data: string) => typed.push(data),
    folder: (id: string) => (id === 'home' ? '/Users/owner/notes' : undefined),
  } as unknown as Terminals;

  return { opened, typed, terminals };
};

const app = (terminals: Terminals) =>
  mountRoutes(
    '/api',
    createTerminalRoutes(
      {
        code: { terminalDirectory: async () => undefined },
        conversations: { workingDirectory: async () => '/work/visor' },
        agents: createAgentLauncher({
          projects: async () => ['/work/visor'],
          directoryOf: terminals.folder,
          find: (command) =>
            command === 'pi' || command === 'claude' ? `/bin/${command}` : undefined,
          home: () => '/Users/owner',
        }),
      },
      terminals,
      () => ({ streams: new Set(), authorized: async () => true }),
      createTerminalChatService(),
      async () => false,
    ),
  );

const start = (routes: ReturnType<typeof app>, body: object) =>
  routes.request('/api/terminals/agents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('a pane shell is named first and starts when its pane opens it, and one never named is unknown', async () => {
  const { opened, terminals } = shells();
  const routes = app({ ...terminals, shells: () => [] });

  const post = (path: string, body: object) =>
    routes.request(path === 'panes' ? `/api${PANE_SHELLS_ROUTE}` : `/api/terminals/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const host = '00000000-0000-4000-8000-000000000001';
  const started = await post('panes', { place: { kind: 'conversation', key: 'TEST-1' }, host });
  const { id } = (await started.json()) as { id: string };

  expect(started.status).toBe(200);
  expect(id).toMatch(PANE_TERMINAL);
  expect(opened).toEqual([]);
  expect((await post('panes', { place: { kind: 'elsewhere' }, host })).status).toBe(400);
  expect((await post('panes', { place: { kind: 'home' }, host: 'this Mac' })).status).toBe(400);
  expect((await routes.request(`/api${PANE_SHELLS_ROUTE}?host=this-Mac`)).status).toBe(400);
  expect(await (await routes.request(`/api${PANE_SHELLS_ROUTE}?host=${host}`)).json()).toEqual({
    shells: [],
  });

  expect(await (await post(`${id}/open`, { cols: 120, rows: 40 })).json()).toEqual({
    ok: true,
    folder: '/work/visor',
  });
  expect(opened).toEqual([{ id, folder: '/work/visor' }]);

  const never = await post('pane-0000000000000000/open', { cols: 80, rows: 24 });

  expect(never.status).toBe(400);
  expect(await never.json()).toEqual({ error: 'Unknown terminal.' });
});

test('lists the agents this machine has', async () => {
  const response = await app(shells().terminals).request('/api/terminals/agents');

  expect(
    ((await response.json()) as { agents: { id: string }[] }).agents.map(({ id }) => id),
  ).toEqual(['pi', 'claude']);
});

test('starts a shell in the chosen place and types the agent’s command into it', async () => {
  const { opened, typed, terminals } = shells();
  const routes = app(terminals);

  const response = await start(routes, { agent: 'pi', place: { kind: 'here' }, from: 'home' });
  const { id, folder: directory } = (await response.json()) as { id: string; folder: string };

  expect(id).toMatch(AGENT_TERMINAL);
  expect(directory).toBe('/Users/owner/notes');
  expect(opened).toEqual([{ id, folder: directory }]);
  expect(typed).toEqual(['pi\r']);
});

test('refuses an agent the machine lacks and a directory that isn’t a project', async () => {
  const routes = app(shells().terminals);

  expect((await start(routes, { agent: 'codex', place: { kind: 'home' } })).status).toBe(400);
  expect(
    (await start(routes, { agent: 'pi', place: { kind: 'project', path: '/etc' } })).status,
  ).toBe(400);
  expect((await start(routes, { agent: 'rm', place: { kind: 'home' } })).status).toBe(400);
});
