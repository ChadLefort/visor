import { afterEach, beforeAll, expect, it } from 'bun:test';
import { dirname } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { GIT_ROUTES } from '@visor/shared/git';

import { createApiHandler } from '@/server/api';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { openApplication } from '@/server/runtime/application';
import { createFixtureModels } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';

import { commitIn, gitAt, IDENTITY, makeRepo, removeRepos } from './repo.fixture';

const cleanups: (() => Promise<void>)[] = [];

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  await removeRepos();
});

// The whole app, signed in, with a project whose checkout has a branch and a change to stage.
const signedIn = async () => {
  const { path } = await makeRepo();

  gitAt(path, 'switch', '-q', '-c', 'feature');
  await commitIn(path, 'Feature work', { 'feature.txt': 'x\n' });
  await Bun.write(`${path}/change.txt`, 'new\n');

  const config = loadConfig({});
  const owner = await createAuthFixture(config.origin);

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    home: dirname(path),
  });

  await app.projects.addProject({ path });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
  });

  const send = (url: string, cookie?: string, init: { method?: string; body?: unknown } = {}) =>
    api.fetch(
      new Request(`${config.origin}${url}`, {
        method: init.method ?? 'GET',
        ...(init.body ? { body: JSON.stringify(init.body) } : {}),
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
        },
      }),
    );

  const session = await send('/api/auth/sign-in/username', undefined, {
    method: 'POST',
    body: owner.credentials,
  });

  const cookie = session.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  return {
    path,
    request: (url: string, init?: { method?: string; body?: unknown }) => send(url, cookie, init),
  };
};

it("reads and changes a Code folder's checkout through the Git routes", async () => {
  const { path, request } = await signedIn();
  const folder = `folder=${encodeURIComponent(path)}`;

  const status = await (await request(`${GIT_ROUTES.status.path}?${folder}`)).json();

  expect(status).toMatchObject({
    branch: 'feature',
    unstaged: [{ path: 'change.txt', change: 'untracked' }],
  });

  const graph = await (
    await request(`${GIT_ROUTES.graph.path}?${folder}&scope=all&ref=main&ref=feature`)
  ).json();

  expect(graph.rows.map((row: { subject: string }) => row.subject)).toEqual([
    'Feature work',
    'First',
  ]);

  const staged = await request(`${GIT_ROUTES.action.path}?${folder}`, {
    method: GIT_ROUTES.action.method,
    body: { action: { kind: 'stage', selection: { paths: ['change.txt'] } } },
  });

  expect(await staged.json()).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'diff', '--cached', '--name-only')).toBe('change.txt');
});

it('refuses a request that names no checkout, or a folder Code does not list', async () => {
  const { path, request } = await signedIn();

  expect((await request(GIT_ROUTES.status.path)).status).toBe(400);
  expect(
    (await request(`${GIT_ROUTES.status.path}?folder=${encodeURIComponent(dirname(path))}`)).status,
  ).toBe(400);
});

it('asks Visor in a new chat for a Code folder, which works in that folder', async () => {
  const { path, request } = await signedIn();

  const asked = await request(`${GIT_ROUTES.ask.path}?folder=${encodeURIComponent(path)}`, {
    method: GIT_ROUTES.ask.method,
    body: { intent: 'commit' },
  });

  const { key, error } = await asked.json();

  expect(error).toBeUndefined();

  const chat = await (await request(`/api/tickets/${key}`)).json();

  expect(chat.ticket).toMatchObject({ kind: 'chat', repository: path });
  expect(chat.ticket.description).toContain('Commit the changes in this checkout');
});

it("finds which of a message's ids name a commit in the checkout, in one request", async () => {
  const { path, request } = await signedIn();
  const id = gitAt(path, 'rev-parse', 'HEAD');

  const resolved = await request(`${GIT_ROUTES.resolve.path}?folder=${encodeURIComponent(path)}`, {
    method: GIT_ROUTES.resolve.method,
    body: { hashes: [id.slice(0, 7), 'abcdef0123'] },
  });

  expect(await resolved.json()).toEqual({
    commits: {
      [id.slice(0, 7)]: { state: 'found', id, short: id.slice(0, 7), subject: 'Feature work' },
      abcdef0123: { state: 'missing' },
    },
  });
});

it('refuses ids that are no commit id at all, or too many at once', async () => {
  const { path, request } = await signedIn();
  const url = `${GIT_ROUTES.resolve.path}?folder=${encodeURIComponent(path)}`;

  const ask = (hashes: string[]) =>
    request(url, { method: GIT_ROUTES.resolve.method, body: { hashes } });

  expect((await ask(['HEAD'])).status).toBe(400);
  expect(
    (await ask(Array.from({ length: 51 }, (_, index) => `abcdef${index + 1000}`))).status,
  ).toBe(400);
});

it('asks Visor to explain a commit by its short id and subject', async () => {
  const { path, request } = await signedIn();
  const commit = gitAt(path, 'rev-parse', 'HEAD');

  const asked = await request(`${GIT_ROUTES.ask.path}?folder=${encodeURIComponent(path)}`, {
    method: GIT_ROUTES.ask.method,
    body: { intent: 'explain', commit },
  });

  const { key } = await asked.json();
  const chat = await (await request(`/api/tickets/${key}`)).json();

  expect(chat.ticket.description).toBe(`Explain commit ${commit.slice(0, 7)} Feature work`);
});
