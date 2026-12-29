import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { writeIn } from '~/server/git/repo.fixture';
import { setPin } from '~/server/pins/pins';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createProjectRoutes } from './project-route';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openProjects = async (names: readonly string[]) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-project-order-')));
  const paths = names.map((name) => join(directory, name));

  await Promise.all(paths.map((path) => Bun.spawn(['git', 'init', '--quiet', path]).exited));

  const config = { ...loadConfig({}), database: join(directory, 'profile', 'state.sqlite') };
  const app = await openFixtureApplication({ config, modelOptions: createFixtureModels().options });

  cleanup.push(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  await app.projects.addProjects({ paths });

  const routes = mountRoutes('/api', createProjectRoutes(app.projects));
  const at = (name: string) => join(directory, name);

  return {
    app,
    at,
    order: async () =>
      (await app.dashboard()).projects?.map(({ path }) => path.slice(directory.length + 1)),
    files: (query: string) => routes.request(`/api/projects/files${query}`),
    setUp: (body: object) =>
      routes.request('/api/projects/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    chats: (query: string) => routes.request(`/api/projects/chats${query}`),
    move: (body: object) =>
      routes.request('/api/projects/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
};

it('moves a project group before or after another and keeps pinned projects first', async () => {
  const { app, at, order, move } = await openProjects(['alpha', 'beta', 'gamma']);

  expect(await order()).toEqual(['alpha', 'beta', 'gamma']);

  await setPin(app.pins, { pin: { kind: 'project', path: at('gamma') }, pinned: true });
  expect(await order()).toEqual(['gamma', 'alpha', 'beta']);

  const moved = await move({ path: at('beta'), target: at('alpha'), place: 'before' });

  expect(moved.status).toBe(200);
  expect(await moved.json()).toEqual({ ok: true });
  expect(await order()).toEqual(['gamma', 'beta', 'alpha']);

  await Bun.spawn(['git', 'init', '--quiet', at('delta')]).exited;
  await app.projects.addProject({ path: at('delta') });
  expect(await order()).toEqual(['gamma', 'beta', 'alpha', 'delta']);

  await setPin(app.pins, { pin: { kind: 'project', path: at('gamma') }, pinned: false });
  expect(await order()).toEqual(['gamma', 'beta', 'alpha', 'delta']);

  expect((await move({ path: at('delta'), target: at('gamma'), place: 'before' })).status).toBe(
    200,
  );
  expect(await order()).toEqual(['delta', 'gamma', 'beta', 'alpha']);
});

it('refuses a move across pins, onto a project that is gone, or that says no place', async () => {
  const { app, at, order, move } = await openProjects(['alpha', 'beta']);

  await setPin(app.pins, { pin: { kind: 'project', path: at('beta') }, pinned: true });

  for (const body of [
    { path: at('alpha'), target: at('beta'), place: 'before' },
    { path: at('alpha'), target: at('alpha'), place: 'after' },
    { path: at('alpha'), target: at('gone'), place: 'after' },
    { path: at('alpha'), target: at('beta'), place: 'on' },
    { path: at('alpha'), target: at('beta') },
  ]) {
    const response = await move(body);

    expect(response.ok, JSON.stringify(body)).toBe(false);
  }

  expect(await order()).toEqual(['beta', 'alpha']);
});

it('counts the chats removing a project deletes, and refuses a count that names no project', async () => {
  const { at, chats } = await openProjects(['alpha']);
  const counted = await chats(`?path=${encodeURIComponent(at('alpha'))}`);

  expect(counted.status).toBe(200);
  expect(await counted.json()).toEqual({ chats: 0 });
  expect((await chats('')).status).toBe(400);
});

it('saves where a project runs and its files in one go, and leaves out what isn’t named', async () => {
  const { app, at, files, setUp } = await openProjects(['alpha']);
  const path = at('alpha');
  const saved = async () => (await app.dashboard()).projects?.[0];

  await writeIn(path, '.gitignore', '.env\n');
  await writeIn(path, '.env', 'TOKEN=made-up\n');
  expect(await saved()).not.toHaveProperty('vm');

  expect((await setUp({ path, vm: path, files: ['.env'] })).status).toBe(200);
  expect(await saved()).toMatchObject({ vm: path, filesPicked: true });

  expect((await setUp({ path, vm: null })).status).toBe(200);
  expect(await saved()).toMatchObject({ vm: null, filesPicked: true });

  const listed = await files(`?path=${encodeURIComponent(path)}`);

  expect(await listed.json()).toEqual({ files: [{ path: '.env', picked: true }] });

  for (const body of [
    { path, vm: '/elsewhere' },
    { path, files: ['../secrets'] },
    { path, files: ['.git/config'] },
    { path, files: ['.gitignore'] },
    { path: '/elsewhere', vm: null },
  ]) {
    expect((await setUp(body)).ok, JSON.stringify(body)).toBe(false);
  }
});

it('adds projects with where they run, and keeps what a project already has', async () => {
  const { app, at } = await openProjects(['alpha']);

  await Bun.spawn(['git', 'init', '--quiet', at('beta')]).exited;
  await app.projects.addProjects({ paths: [at('alpha'), at('beta')], inVm: true });

  const [alpha, beta] = (await app.dashboard()).projects ?? [];

  expect(alpha).not.toHaveProperty('vm');
  expect(beta?.vm).toBe(at('beta'));
});
