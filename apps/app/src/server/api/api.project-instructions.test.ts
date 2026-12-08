import { afterEach, expect, test } from 'bun:test';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSettingsRepository } from '~/server/settings/repository';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const agent = (description: string) => `---\ndescription: ${description}\n---\nHelp.`;

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-project-instructions-api-'));
  const project = join(root, 'project');
  const global = join(root, 'global');

  await mkdir(join(project, '.git'), { recursive: true });
  await mkdir(global);
  await writeFile(join(global, 'Coder.md'), agent('Global coder'));

  const config = loadConfig({
    JIRA_WORKSPACE: project,
    AGENTS_ROOT: global,
    VISOR_DATABASE: join(root, 'profile', 'state.sqlite'),
  });

  const owner = await createAuthFixture(config.origin);
  const settings = await createSettingsRepository(owner.store);
  const initial = await settings.read();

  await settings.update({
    revision: initial.revision,
    settings: { ...initial.settings, jiraProjects: { PROJ: [project] }, agentsRoot: global },
  });

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    settings,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(root, { recursive: true, force: true });
  });

  const request = (path: string, body?: object, cookie?: string) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );

  const signedIn = await request('/api/auth/sign-in', owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected a session cookie.');

  return {
    root,
    project,
    read: (path: string) => request(path, undefined, cookie),
    send: (path: string, body: object) => request(path, body, cookie),
  };
};

test("reads and saves a project's AGENTS.md, for the owner's projects only", async () => {
  const f = await fixture();
  const path = `/api/project-instructions?project=${encodeURIComponent(f.project)}`;

  expect(await (await f.read(path)).json()).toMatchObject({
    name: 'AGENTS.md',
    path: join(f.project, 'AGENTS.md'),
    state: 'missing',
    writable: true,
  });

  await writeFile(join(f.project, 'CLAUDE.md'), 'For Claude.');
  expect(await (await f.read(path)).json()).toMatchObject({
    state: 'missing',
    loaded: 'CLAUDE.md',
  });

  const saved = await f.send('/api/project-instructions', { project: f.project, text: 'Use Bun.' });

  expect(await saved.json()).toMatchObject({ state: 'ready', text: 'Use Bun.' });
  expect((await (await f.read(path)).json()).loaded).toBeUndefined();
  expect(await readFile(join(f.project, 'AGENTS.md'), 'utf8')).toBe('Use Bun.');

  expect((await f.read('/api/project-instructions?project=/unavailable')).status).toBe(400);
  expect((await f.read('/api/project-instructions')).status).toBe(400);
  expect(
    (await f.send('/api/project-instructions', { project: f.root, text: 'Rules.' })).status,
  ).toBe(400);
  expect(await readFile(join(f.root, 'AGENTS.md'), 'utf8').catch(() => 'none')).toBe('none');
});

test("lists, adds, renames and removes a project's definitions, and none of it leaves the folder", async () => {
  const f = await fixture();
  const place = { project: f.project, folder: 'visor', name: 'Coder' };
  const agents = join(f.project, '.visor', 'agents');
  const parent = join(f.project, '.visor');

  const exists = (path: string) =>
    access(path).then(
      () => true,
      () => false,
    );

  const files = async () =>
    (await (await f.read(`/api/subagent-files?project=${encodeURIComponent(f.project)}`)).json())
      .files;

  expect(
    await (await f.send('/api/subagent-files/create', { ...place, text: agent('Ours') })).json(),
  ).toMatchObject({
    scope: 'project',
    path: join(agents, 'Coder.md'),
    look: { description: 'Ours' },
  });
  expect(await files()).toMatchObject([
    { scope: 'global', name: 'Coder', replaced: true },
    { scope: 'project', name: 'Coder', replaces: true },
  ]);

  await writeFile(join(parent, 'Bait.md'), agent('Bait'));

  for (const [path, body] of [
    ['/api/subagent-files', { ...place, name: '../Bait', text: agent('Overwritten') }],
    ['/api/subagent-files/create', { ...place, name: '../Escaped', text: agent('Escaped') }],
    ['/api/subagent-files/rename', { ...place, to: '../Up' }],
    ['/api/subagent-files/remove', { ...place, name: '../Bait' }],
  ] as const) {
    expect((await f.send(path, body)).status).toBe(400);
  }

  expect(await readFile(join(parent, 'Bait.md'), 'utf8')).toBe(agent('Bait'));
  expect(await exists(join(parent, 'Escaped.md'))).toBe(false);
  expect(await exists(join(parent, 'Up.md'))).toBe(false);
  expect(await exists(join(agents, 'Coder.md'))).toBe(true);

  expect(
    await (await f.send('/api/subagent-files/rename', { ...place, to: 'Builder' })).json(),
  ).toMatchObject({ name: 'Builder' });
  expect((await f.send('/api/subagent-files/remove', { ...place, name: 'Builder' })).status).toBe(
    200,
  );
  expect(await files()).toMatchObject([{ scope: 'global', name: 'Coder' }]);
});
