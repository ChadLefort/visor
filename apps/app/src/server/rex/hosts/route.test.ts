import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { TERMINAL } from '~/server/rex/protocol';

import { createRexHosts } from './registry';
import { createRexHostRoutes } from './route';
import { fakeSsh } from './ssh.fixture';

const ATLAS = 'host:00000000-0000-4000-8000-00000000a71a';
const PBODY = 'host:00000000-0000-4000-8000-00000000b0d1';
const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';

const hooks = () => ({ streams: new Set<() => void>(), authorized: async () => true });

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

type RexOptions = NonNullable<Parameters<typeof fakeSsh>[0][string]['rex']>;

const routes = async (rex: RexOptions = {}) => {
  const directory = await mkdtemp(join(tmpdir(), 'rex-hosts-'));

  const ssh = fakeSsh({
    'chell@atlas': {
      rex: {
        processes: { [BLOCK]: { cwd: '/home/chell', argv0: 'claude' } },
        titles: { [BLOCK]: `\u001b]0;\u202eowned${'x'.repeat(500)}` },
        ...rex,
      },
    },
    'chell@pbody': { refuse: true },
  });

  const hosts = createRexHosts({
    hosts: async () => [
      { id: ATLAS, label: 'Atlas', endpoints: ['ssh://chell@atlas'] },
      { id: PBODY, label: 'P-body', endpoints: ['ssh://chell@pbody'] },
    ],
    spawn: ssh.spawn,
    env: {},
    directory: { path: async () => directory, record: async () => {} },
  });

  cleanups.push(async () => {
    hosts.close();
    ssh.drop();
    await rm(directory, { recursive: true, force: true });
  });

  return mountRoutes('/api', createRexHostRoutes(hosts, hooks));
};

const post = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test("answers 404 for a host that isn't in Rex's list, or isn't a host id", async () => {
  const app = await routes();

  for (const host of ['host:00000000-0000-4000-8000-000000000000', 'host:..', 'atlas']) {
    expect((await app.request(`/api/rex/hosts/${host}/sessions`)).status).toBe(404);
  }
});

test("a host's panes never open as chats, and their labels come short and printable", async () => {
  const app = await routes();
  const response = await app.request(`/api/rex/hosts/${ATLAS}/sessions`);
  const { sessions } = await response.json();

  const panes = sessions.flatMap(
    (session: { windows: { panes: { id: string; label: string; chatHarness: unknown }[] }[] }) =>
      session.windows.flatMap((window) => window.panes),
  );

  const pane = panes.find(({ id }: { id: string }) => id === BLOCK);

  expect(panes.map(({ chatHarness }: { chatHarness: unknown }) => chatHarness)).toEqual(
    panes.map(() => null),
  );
  expect(pane.label).not.toMatch(/\p{Cc}|\u202e/u);
  expect(pane.label.length).toBeLessThanOrEqual(128);
});

test('lists the hosts, one answering and one not', async () => {
  const app = await routes();
  const { hosts } = await (await app.request('/api/rex/hosts')).json();

  expect(
    hosts.map(({ id, problem }: { id: string; problem: string | null }) => [id, problem]),
  ).toEqual([
    [ATLAS, null],
    [PBODY, "Visor couldn't sign in to P-body over SSH."],
  ]);
});

test("answers 502 when a host's tunnel can't open", async () => {
  const app = await routes();
  const response = await app.request(`/api/rex/hosts/${PBODY}/sessions`);

  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: "Visor couldn't sign in to P-body over SSH." });
});

test('starts no agent on a host', async () => {
  const app = await routes();

  const created = await app.request(
    `/api/rex/hosts/${ATLAS}/sessions`,
    post({ agent: { agent: 'pi', place: 'here' } }),
  );

  const action = await app.request(
    `/api/rex/hosts/${ATLAS}/sessions/${SESSION}/actions`,
    post({ action: 'new-agent', agent: 'pi', place: 'split-right' }),
  );

  expect([created.status, action.status]).toEqual([400, 400]);
  expect((await app.request(`/api/rex/hosts/${ATLAS}/sessions`, post({}))).status).toBe(200);
});

test("leaves this machine's chat, composer and keys off a host", async () => {
  const app = await routes();
  const pane = `/api/rex/hosts/${ATLAS}/blocks/${SESSION}/${BLOCK}`;

  expect((await app.request(`${pane}/chat/events`)).status).toBe(404);
  expect((await app.request(`${pane}/composer`)).status).toBe(404);
  expect((await app.request(`${pane}/keys`, post({ steps: [], message: 'hi' }))).status).toBe(404);
});

test("reads a host pane's screen", async () => {
  const app = await routes();
  const response = await app.request(`/api/rex/hosts/${ATLAS}/blocks/${SESSION}/${BLOCK}/screen`);

  expect(response.status).toBe(200);
  expect((await response.json()).vt).toContain('line');
});

test("a host's Rex error text never reaches the phone", async () => {
  const app = await routes({ failing: TERMINAL.write });

  const response = await app.request(
    `/api/rex/hosts/${ATLAS}/blocks/${SESSION}/${BLOCK}/input`,
    post({ data: 'ls' }),
  );

  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: "The host's Rex couldn't do that." });
});

test("refuses a host pane's screen at a size no terminal has", async () => {
  const app = await routes({ size: { columns: 70_000, rows: 24 } });
  const response = await app.request(`/api/rex/hosts/${ATLAS}/blocks/${SESSION}/${BLOCK}/screen`);

  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: "Rex's answer isn't one Visor understands." });
});
