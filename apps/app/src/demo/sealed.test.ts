import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { configure } from '@earendil-works/pi-durable';
import { EDITOR_API_PATHS, EDITOR_API_ROOT } from '@visor/shared/code/paths';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { eventually } from '@visor/testing/eventually.fixture';
import { realHome, sealConnections } from '@visor/testing/isolation/isolation';

import { rexSocket } from '~/server/rex/socket';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { openDemoApi, refuseSpawns } from './api.fixture';
import { sealedOverrides, sealedSettings } from './sealed';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const sealedDemo = async (instances: SettingsValues['instances'] = []) => {
  const demo = await openDemoApi(async (paths, config) => {
    const settings = createMemorySettings(config);
    const { revision, settings: values } = await settings.read();

    await settings.update({ revision, settings: { ...values, instances } });

    return { settings: sealedSettings(settings), ...sealedOverrides(paths) };
  });

  cleanups.push(
    demo.close,
    sealConnections(() => []),
  );

  return demo;
};

const spawns = () => {
  const refused = refuseSpawns();

  cleanups.push(refused.restore);

  return refused.asked;
};

test('a terminal shows a line and starts no shell, whatever is typed', async () => {
  const asked = spawns();
  const { home, request } = await sealedDemo();

  expect(
    await (await request('/api/terminals/home/open', { cols: 80, rows: 24 })).json(),
  ).toMatchObject({ ok: true });
  expect((await request('/api/terminals/home/input', { data: 'touch typed\r' })).status).toBe(200);

  const events = await request('/api/terminals/home/events');
  const reader = events.body?.getReader();
  const first = new TextDecoder().decode((await reader?.read())?.value);

  await reader?.cancel();
  expect(first).toContain('This demo starts no shell, so nothing typed here runs.');
  expect(existsSync(join(home, 'typed'))).toBe(false);
  expect(asked).toEqual([]);
});

test("a chat's commands never start", async () => {
  const { app, repository, request } = await sealedDemo();

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Sealed', description: '' });

  const id = await app.conversations.conversationId('PROJ-1');

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);
  await app.harness.commit((tx) => configure(tx, id, { cwd: repository }), BACKGROUND_CONTEXT);

  const requestId = crypto.randomUUID();

  expect(
    (await request('/api/tickets/PROJ-1/shell', { command: 'touch ran', shared: false, requestId }))
      .status,
  ).toBe(202);

  const command = await eventually(async () => {
    const { messages, shells } = await app.conversations.snapshot('PROJ-1');
    const message = messages.find((item) => item.shell?.requestId === requestId);
    const shell = message && (shells?.[message.id] ?? message.shell);

    return shell?.status === 'done' ? shell : undefined;
  });

  expect(command.output).toContain('This demo runs no commands on this Mac.');
  expect(existsSync(join(repository, 'ran'))).toBe(false);
});

test("directories outside the demo's home are refused, saying nothing of what's there", async () => {
  const { root, home, repository, outside, request } = await sealedDemo();

  await symlink(outside, join(home, 'way-out'));

  const check = async (path: string) => {
    const response = await request(`/api/folders/check?path=${encodeURIComponent(path)}`);

    return [response.status, await response.text()];
  };

  const [status, refusal] = await check(outside);

  expect(status).toBe(400);
  expect(refusal).toContain('works only in directories inside');
  expect(await check(join(root, 'missing'))).toEqual([status, refusal]);
  expect((await check(join(home, 'way-out')))[1]).toContain('works only in directories inside');
  expect((await check(repository))[0]).toBe(200);

  const chat = await request('/api/chats', { content: 'Hi', mode: 'folder', folder: outside });

  expect(await chat.text()).toContain('works only in directories inside');

  const project = await request('/api/projects', { paths: [outside] });

  expect(JSON.stringify(await project.json())).not.toContain(outside);
});

test("pictures outside the demo's home aren't shown", async () => {
  const { home, outside, request } = await sealedDemo();

  await writeFile(join(outside, 'photo.png'), PNG);
  await writeFile(join(home, 'photo.png'), PNG);

  const picture = (path: string) => request(`/api/local-image?path=${encodeURIComponent(path)}`);

  expect((await picture(join(outside, 'photo.png'))).status).toBe(404);
  expect((await picture(join(home, 'photo.png'))).status).toBe(200);
});

test("the editor runs none of a project's own tools", async () => {
  const asked = spawns();
  const { repository, request } = await sealedDemo();

  await writeFile(join(repository, 'index.ts'), 'export const a =1\n');
  Bun.spawnSync(['git', 'add', '.'], { cwd: repository });
  expect((await request('/api/projects', { paths: [repository] })).status).toBe(200);

  const code = (name: keyof typeof EDITOR_API_PATHS, body: object) =>
    request(`${EDITOR_API_ROOT}${EDITOR_API_PATHS[name]}`, { folder: repository, ...body });

  const lint = await code('lint', { path: 'index.ts', text: 'export const a =1\n' });

  expect(await lint.json()).toEqual({ problems: [] });

  const query = new URLSearchParams({ folder: repository, language: 'typescript' });
  const lsp = await request(`${EDITOR_API_ROOT}${EDITOR_API_PATHS.lspEvents}?${query}`);

  await lsp.body?.cancel();

  const save = await code('file', { path: 'index.ts', text: 'export const a =2\n', format: true });

  expect(save.status).toBe(200);
  expect(await Bun.file(join(repository, 'index.ts')).text()).toBe('export const a =2\n');
  expect((await code('trash', { path: 'index.ts' })).status).toBe(200);
  expect(existsSync(join(repository, 'index.ts'))).toBe(false);
  expect(asked).toEqual([]);
});

test('settings keep the directories, browser and instances the demo set up', async () => {
  const { app, outside, request } = await sealedDemo();
  const { revision, settings } = await app.settings.snapshot();

  const save = (changes: object) =>
    request('/api/settings', { revision, settings: { ...settings, ...changes } }, 'PUT');

  expect((await save({ agentsRoot: outside })).status).toBe(400);
  expect((await save({ chromeEndpoint: 'http://127.0.0.1:9222' })).status).toBe(400);
  expect(
    (await save({ instances: [{ url: 'http://127.0.0.1:9', name: 'Elsewhere' }] })).status,
  ).toBe(400);
  expect((await save({ botChatRetentionDays: 5 })).status).toBe(200);

  const memory = createMemorySettings({
    ...settings,
    jiraProjects: { TEST: ['/repo/a'], GEL: ['/repo/a'], CORE: ['/repo/a'] },
  });

  const guarded = sealedSettings(memory);
  const before = await guarded.read();

  await expect(
    guarded.update({
      revision: before.revision,
      settings: {
        ...before.settings,
        jiraProjects: { CORE: ['/repo/a'], GEL: ['/repo/a'], TEST: ['/repo/a'] },
        botChatRetentionDays: 6,
      },
    }),
  ).resolves.toMatchObject({ settings: { botChatRetentionDays: 6 } });
});

test('no request makes it reach another server, on this Mac or off it', async () => {
  const reached: string[] = [];

  const elsewhere = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (incoming) => {
      reached.push(new URL(incoming.url).pathname);

      return Response.json({});
    },
  });

  cleanups.push(() => elsewhere.stop(true));

  const origin = elsewhere.url.origin;
  const { request } = await sealedDemo([{ url: origin, name: 'Elsewhere' }]);

  await request(`/api/instances/status?url=${encodeURIComponent(origin)}`);
  await request('/api/link/invite', { origin });
  await request('/api/link/join', { code: 'ABCD-EFGH', origin });
  await request(`/api/link/backends?url=${encodeURIComponent(origin)}`);
  expect(reached).toEqual([]);
});

test('a sealed process reaches its own servers on 127.0.0.1 and nothing else, by any transport', async () => {
  const serve = () =>
    Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('here') });

  const own = serve();
  const other = serve();

  cleanups.push(
    () => own.stop(true),
    () => other.stop(true),
    sealConnections(() => [own.port ?? 0]),
  );

  expect(await (await fetch(own.url)).text()).toBe('here');

  const port = other.port ?? 0;
  const socket = { data: () => {} };

  for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${own.port}/`]) {
    await expect(fetch(url)).rejects.toThrow('reaches only its own servers');
  }

  await expect(fetch('http://localhost/', { unix: '/tmp/any.sock' })).rejects.toThrow(
    'reaches only its own servers',
  );
  expect(() => new WebSocket(`ws://127.0.0.1:${port}/`)).toThrow('reaches only its own servers');
  expect(() => Bun.connect({ hostname: '127.0.0.1', port, socket })).toThrow(
    'reaches only its own servers',
  );
  expect(() => net.connect({ host: '127.0.0.1', port })).toThrow('reaches only its own servers');
  expect(() => tls.connect({ host: '127.0.0.1', port })).toThrow('reaches only its own servers');
});

test('a sealed process reaches the one socket it made, not its neighbor or the real Rex', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sealed-socket-'));
  const own = join(directory, 'own.sock');
  const neighbor = join(directory, 'neighbor.sock');
  const real = rexSocket({}, realHome(), 'darwin') ?? '';

  const servers = [own, neighbor].map((unix) =>
    Bun.serve({ unix, fetch: () => new Response('here') }),
  );

  cleanups.push(
    () => rm(directory, { recursive: true, force: true }),
    ...servers.map((server) => () => server.stop(true)),
    sealConnections(() => [own]),
  );

  expect(await (await fetch('http://localhost/', { unix: own })).text()).toBe('here');

  for (const unix of [neighbor, directory, `${own}.other`, real]) {
    await expect(fetch('http://localhost/', { unix })).rejects.toThrow(
      'reaches only its own servers',
    );
    expect(() => new WebSocket(`ws+unix://${encodeURI(unix)}:/api/control`)).toThrow(
      'reaches only its own servers',
    );
  }
});

test("sharing's certificates never reach the keychain", async () => {
  const asked = spawns();
  const { request } = await sealedDemo();

  expect((await request('/api/sharing/trust', {})).status).toBeGreaterThanOrEqual(400);
  expect(asked).toEqual([]);
});

test('a played terminal opens in the worktree of the ticket once there is one', () => {
  const home = '/home/chell';
  const size = { cols: 80, rows: 24 };
  const worktrees: { folder: string; branch: string }[] = [];

  const { terminals } = sealedOverrides({
    root: home,
    home,
    database: join(home, 'visor.db'),
    playedWorktree: () => worktrees[0],
  });

  if (!terminals) throw new Error('A sealed demo has no terminals.');

  expect(terminals.open('before', home, size)).toBe('~/test-chambers');

  const folder = join(home, 'worktrees/TEST-436-phones');

  worktrees.push({ folder, branch: 'TEST-436-phones' });

  expect(terminals.open('after', home, size)).toBe('~/worktrees/TEST-436-phones');
  expect(terminals.folder('after')).toBe(folder);
  expect(terminals.replay('after')).toContain('TEST-436-phones');
});
