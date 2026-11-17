import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import type { WatchEvent } from '@ff-labs/fff-bun';
import { eventually } from '@visor/testing/eventually.fixture';

import { createApiHandler } from '@/server/api';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import type { WatchTiming } from '@/server/code/search/code-index';
import { fakeCodeIndexes } from '@/server/code/search/code-index.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { openApplication } from '@/server/runtime/application';
import { createFixtureModels } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

// FFF's index of the folder, with a watcher the test brings up and speaks for.
const fixture = async ({ up = true, timing }: { up?: boolean; timing?: WatchTiming } = {}) => {
  const repository = await realpath(await mkdtemp(join(tmpdir(), 'visor-code-changes-')));

  await mkdir(join(repository, 'src'));
  await writeFile(join(repository, '.gitignore'), '.env\n');
  await writeFile(join(repository, '.env'), 'SECRET=1\n');
  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 42;\n');
  await writeFile(join(repository, 'src/gone.ts'), 'export const gone = true;\n');
  Bun.spawnSync(['git', 'init', '-q'], { cwd: repository });

  const config = loadConfig({});
  const owner = await createAuthFixture(config.origin);
  const indexes = fakeCodeIndexes({ up });

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    // The temp folder stands for the owner's home, so the repository can be a project.
    home: dirname(repository),
    codeFinders: { open: indexes.open, ...(timing ? { timing } : {}) },
  });

  // Code watches only the owner's projects and the work in them.
  await app.projects.addProject({ path: repository });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(repository, { recursive: true, force: true });
  });

  const request = (path: string, cookie?: string, init: RequestInit = {}) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...init,
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      }),
    );

  const signedIn = await request('/api/auth/sign-in/username', undefined, {
    method: 'POST',
    body: JSON.stringify(owner.credentials),
  });

  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  // What the folder's watcher says about these paths, as FFF's would once they changed on disk.
  const heard = (...events: [WatchEvent['kind'], string][]) =>
    indexes
      .of(repository)
      .send(events.map(([kind, path]) => ({ kind, path: join(repository, path) })));

  return { repository, request, cookie, api, indexes, heard };
};

const decoder = new TextDecoder();

// Reads events until they include this, as a page's stream would.
const readUntil = async (reader: ReadableStreamDefaultReader<Uint8Array>, wanted: string) => {
  let events = '';

  while (!events.includes(wanted)) {
    const { value, done } = await reader.read();

    if (done) break;

    events += decoder.decode(value);
  }

  return events;
};

const stream = (response: Response) => {
  const reader = response.body?.getReader();

  if (!reader) throw new Error('Expected a stream.');

  return reader;
};

// The stream answers once the folder's watcher listens, so a change written after it is heard. One
// that gave up answers with why instead.
const listening = async (response: Response) => {
  if (response.status !== 200)
    throw new Error(`No watcher: ${response.status} ${await response.text()}`);

  return stream(response);
};

const changesPath = (folder: string) => `/api/code/changes?folder=${encodeURIComponent(folder)}`;

it('refuses anyone signed out, folders it doesn’t know and anything but one folder', async () => {
  const { repository, request, cookie } = await fixture();
  const folder = encodeURIComponent(repository);
  const status = async (path: string, who?: string) => (await request(path, who)).status;

  expect(await status(changesPath(repository))).toBe(401);
  expect(await status(changesPath(tmpdir()), cookie)).toBe(400);
  expect(await status(changesPath('/etc'), cookie)).toBe(400);
  expect(await status('/api/code/changes', cookie)).toBe(400);
  expect(await status(`/api/code/changes?folder=${folder}&folder=${folder}`, cookie)).toBe(400);
  expect(await status(changesPath('x'.repeat(5000)), cookie)).toBe(400);
});

it('never tells of changes in another folder a link inside the project leads to', async () => {
  const { repository, request, cookie, heard } = await fixture();
  const outside = await realpath(await mkdtemp(join(tmpdir(), 'visor-linked-folder-')));

  cleanups.push(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'marker.txt'), 'LINKED_MARKER\n');
  await symlink(outside, join(repository, 'src/vendor'));

  const reader = await listening(await request(changesPath(repository), cookie));

  await writeFile(join(outside, 'marker.txt'), 'LINKED_MARKER 2\n');
  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 43;\n');
  await heard(['modified', 'src/vendor/marker.txt'], ['modified', 'src/app.ts']);

  const events = await readUntil(reader, 'src/app.ts');

  await reader.cancel();
  expect(events).not.toContain('marker');
});

it('says which listed files changed or went, never contents or what Git ignores', async () => {
  const { repository, request, cookie, heard } = await fixture();
  const response = await request(changesPath(repository), cookie);
  const reader = await listening(response);

  expect(response.headers.get('content-type')).toBe('text/event-stream');

  await writeFile(join(repository, '.env'), 'SECRET=2\n');
  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 43;\n');
  await heard(['modified', '.env'], ['modified', 'src/app.ts']);

  const changed = await readUntil(reader, 'src/app.ts');

  await rm(join(repository, 'src/gone.ts'));
  await heard(['removed', 'src/gone.ts']);

  const events = changed + (await readUntil(reader, 'src/gone.ts'));

  await reader.cancel();

  const changes = [...events.matchAll(/event: change\ndata: (.*)\n/g)].map(
    ([, data]) => JSON.parse(data ?? '{}') as { changed: string[]; removed: string[] },
  );

  expect(changes.flatMap(({ changed: paths }) => paths)).toContain('src/app.ts');
  expect(changes.flatMap(({ removed }) => removed)).toEqual(['src/gone.ts']);
  expect(events).not.toContain('.env');
  expect(events).not.toContain('answer');
  expect(events).not.toContain('SECRET');
});

it('hears on a new connection after an old one left', async () => {
  const { repository, request, cookie, heard } = await fixture();
  const leaving = await listening(await request(changesPath(repository), cookie));

  await readUntil(leaving, 'event: ping');
  await leaving.cancel();

  const reader = await listening(await request(changesPath(repository), cookie));

  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 43;\n');
  await heard(['modified', 'src/app.ts']);

  const events = await readUntil(reader, 'src/app.ts');

  await reader.cancel();
  expect(events).toContain('src/app.ts');
});

it('answers once a slow watcher comes up, so nothing after the answer goes unheard', async () => {
  const { repository, request, cookie, indexes, heard } = await fixture({ up: false });
  const asked = request(changesPath(repository), cookie);

  // It's tried the watcher while it was down, so the answer waited on it coming up.
  await eventually(() => indexes.opened.some((fake) => fake.refused > 0));
  indexes.letUp();

  const reader = await listening(await asked);

  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 43;\n');
  await heard(['modified', 'src/app.ts']);
  expect(await readUntil(reader, 'src/app.ts')).toContain('src/app.ts');
  await reader.cancel();
});

it('says it can’t watch a folder whose watcher never comes up, and tries afresh next time', async () => {
  const { repository, request, cookie, indexes } = await fixture({
    up: false,
    timing: { retry: 1, tries: 3 },
  });

  const refused = await request(changesPath(repository), cookie);

  expect(refused.status).toBe(503);
  expect(await refused.json()).toMatchObject({
    error: 'Visor could not watch this folder for changes.',
  });

  indexes.letUp();

  const reader = await listening(await request(changesPath(repository), cookie));

  await reader.cancel();
  expect(indexes.opened.length).toBeGreaterThan(1);
});

it('ends a stream once the client has gone, rather than queueing changes for nobody', async () => {
  const { repository, request, cookie, heard } = await fixture();
  const leaving = new AbortController();
  const response = await request(changesPath(repository), cookie, { signal: leaving.signal });
  const reader = stream(response);

  await readUntil(reader, 'event: ping');
  leaving.abort();
  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 44;\n');
  await heard(['modified', 'src/app.ts']);
  expect((await reader.read()).done).toBe(true);
});

it('ends a stream when the owner signs out', async () => {
  const { repository, request, cookie } = await fixture();
  const reader = stream(await request(changesPath(repository), cookie));

  await readUntil(reader, 'event: ping');
  await request('/api/auth/sign-out', cookie, { method: 'POST' });
  expect((await reader.read()).done).toBe(true);
});
