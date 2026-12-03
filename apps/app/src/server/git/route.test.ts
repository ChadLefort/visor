import { afterEach, expect, it } from 'bun:test';
import { dirname } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { GIT_ROUTES } from '@visor/shared/git/git';

import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import type { RemoteImage } from '~/server/images/remote-image';
import { openApplication } from '~/server/runtime/application';
import { createFixtureModels } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { commitIn, gitAt, makeRepo, removeRepos, setGitIdentity } from './repo.fixture';

const cleanups: (() => Promise<void>)[] = [];

setGitIdentity();

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  await removeRepos();
});

const signedIn = async (loadImage?: (url: string) => Promise<RemoteImage | undefined>) => {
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
    gitAvatars: { loadImage },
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

  const session = await send('/api/auth/sign-in', undefined, {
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

it("reads and changes a Code directory's checkout through the Git routes", async () => {
  const { path, request } = await signedIn();
  const directory = `folder=${encodeURIComponent(path)}`;

  const status = await (await request(`${GIT_ROUTES.status.path}?${directory}`)).json();

  expect(status).toMatchObject({
    branch: 'feature',
    unstaged: [{ path: 'change.txt', change: 'untracked' }],
  });

  const graph = await (
    await request(`${GIT_ROUTES.graph.path}?${directory}&scope=all&focus=main&focus=feature`)
  ).json();

  expect(graph.rows.map((row: { subject: string }) => row.subject)).toEqual([
    'Feature work',
    'First',
  ]);

  const staged = await request(`${GIT_ROUTES.action.path}?${directory}`, {
    method: GIT_ROUTES.action.method,
    body: { action: { kind: 'stage', selection: { paths: ['change.txt'] } } },
  });

  expect(await staged.json()).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'diff', '--cached', '--name-only')).toBe('change.txt');
});

it('refuses a request that names no checkout, or a directory Code does not list', async () => {
  const { path, request } = await signedIn();

  expect((await request(GIT_ROUTES.status.path)).status).toBe(400);
  expect(
    (await request(`${GIT_ROUTES.status.path}?folder=${encodeURIComponent(dirname(path))}`)).status,
  ).toBe(400);
});

it('asks Visor in a new chat for a Code directory, which works in that directory', async () => {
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

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

it("carries each author's picture on the graph, the commit and the author list, and serves it", async () => {
  const fetched: string[] = [];

  const { path, request } = await signedIn(async (url) => {
    fetched.push(url);

    return { bytes: PNG.buffer, type: 'image/png' };
  });

  const directory = `folder=${encodeURIComponent(path)}`;

  gitAt(
    path,
    'commit',
    '-q',
    '--allow-empty',
    '--author=Doug Rattmann <5002+doug-rattmann@users.noreply.github.com>',
    '-m',
    'Clean chamber 07',
  );

  const doug = {
    name: 'Doug Rattmann',
    email: '5002+doug-rattmann@users.noreply.github.com',
    avatar: '/api/git/avatar/u5002',
  };

  const owner = { name: 'Owner', email: 'owner@example.com', avatar: null };
  const graph = await (await request(`${GIT_ROUTES.graph.path}?${directory}`)).json();

  expect(graph.rows[0].author).toMatchObject(doug);
  expect(graph.rows.at(-1).author).toMatchObject(owner);
  expect(graph.rows[0].author.tone).not.toBeUndefined();

  const commit = await (
    await request(`${GIT_ROUTES.commit.path}?${directory}&id=${graph.rows[0].id}`)
  ).json();

  expect(commit.author).toMatchObject(doug);

  const authors = await (await request(`${GIT_ROUTES.authors.path}?${directory}`)).json();

  expect(authors.authors).toMatchObject([doug, owner]);

  const picture = await request(doug.avatar);

  expect(picture.status).toBe(200);
  expect(picture.headers.get('content-type')).toBe('image/png');
  expect(picture.headers.get('cache-control')).toBe('private, max-age=86400');
  expect(picture.headers.get('x-content-type-options')).toBe('nosniff');
  expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PNG);
  expect(fetched).toEqual(['https://avatars.githubusercontent.com/u/5002?s=64']);
});

it('answers 404 without asking GitHub for a key that is no picture, and for one it does not have', async () => {
  const fetched: string[] = [];

  const { request } = await signedIn(async (url) => {
    fetched.push(url);

    return undefined;
  });

  for (const key of ['not-a-key', '..%2F..%2Fsecret', 'u0', 'U5001', 'l-', `u${'1'.repeat(13)}`]) {
    expect((await request(`/api/git/avatar/${key}`)).status).toBe(404);
  }

  expect(fetched).toEqual([]);

  expect((await request('/api/git/avatar/u5003')).status).toBe(404);
  expect((await request('/api/git/avatar/u5003')).status).toBe(404);
  expect(fetched).toEqual(['https://avatars.githubusercontent.com/u/5003?s=64']);
});

it('generates a commit message for staged changes and refuses empty staging or partial model refs', async () => {
  const { path, request } = await signedIn();
  const directory = `folder=${encodeURIComponent(path)}`;
  const url = `${GIT_ROUTES.commitMessage.path}?${directory}`;

  const empty = await request(url, { method: GIT_ROUTES.commitMessage.method, body: {} });

  expect(empty.status).toBe(400);

  const partial = await request(url, {
    method: GIT_ROUTES.commitMessage.method,
    body: { provider: 'fixture' },
  });

  expect(partial.status).toBe(400);

  gitAt(path, 'add', 'change.txt');

  const generated = await request(url, { method: GIT_ROUTES.commitMessage.method, body: {} });

  expect(generated.status).toBe(200);
  expect(await generated.json()).toEqual({
    message: 'Fixture response. No external action or verified evidence.',
    truncated: false,
  });
});
