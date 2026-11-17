import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createSettingsRepository } from '@/server/settings/repository';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const agent = (description: string) => `---\ndescription: ${description}\n---\nHelp.`;

// One project the owner has, a global definition, and a profile of the test's own.
const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-subagent-files-api-'));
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

  const signedIn = await request('/api/auth/sign-in/username', owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected a session cookie.');

  return {
    root,
    project,
    global,
    request,
    read: (path: string) => request(path, undefined, cookie),
    send: (path: string, body: object) => request(path, body, cookie),
  };
};

test('every instructions and subagent file route needs a session', async () => {
  const f = await fixture();
  const place = { folder: 'visor', name: 'Docs' };

  for (const path of [
    '/api/subagent-files',
    `/api/project-instructions?project=${encodeURIComponent(f.project)}`,
  ])
    expect((await f.request(path)).status).toBe(401);

  for (const [path, body] of [
    ['/api/subagent-files', { ...place, text: agent('Docs') }],
    ['/api/subagent-files/create', { ...place, text: agent('Docs') }],
    ['/api/subagent-files/rename', { ...place, to: 'Notes' }],
    ['/api/subagent-files/remove', place],
    ['/api/subagent-files/check', { name: 'Docs', text: agent('Docs') }],
    ['/api/project-instructions', { project: f.project, text: 'Rules.' }],
  ] as const)
    expect((await f.request(path, body)).status).toBe(401);

  expect(await readFile(join(f.project, 'AGENTS.md'), 'utf8').catch(() => 'none')).toBe('none');
});

test("lists, adds, renames and removes a project's definitions, and refuses a mistake", async () => {
  const f = await fixture();
  const place = { project: f.project, folder: 'visor', name: 'Coder' };

  const files = async () =>
    (await f.read(`/api/subagent-files?project=${encodeURIComponent(f.project)}`)).json();

  expect((await (await f.read('/api/subagent-files')).json()).files).toMatchObject([
    { scope: 'global', folder: 'pi', name: 'Coder', look: { description: 'Global coder' } },
  ]);

  const created = await f.send('/api/subagent-files/create', { ...place, text: agent('Ours') });

  expect(await created.json()).toMatchObject({
    scope: 'project',
    path: join(f.project, '.visor', 'agents', 'Coder.md'),
    look: { description: 'Ours' },
  });
  expect((await files()).files).toMatchObject([
    { scope: 'global', name: 'Coder', replaced: true },
    { scope: 'project', name: 'Coder', replaces: true },
  ]);

  const refused = await f.send('/api/subagent-files', { ...place, text: 'No front matter.' });

  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ error: 'Agent Coder requires YAML frontmatter.' });
  expect(
    await (await f.send('/api/subagent-files/check', { name: 'Coder', text: 'Nope.' })).json(),
  ).toEqual({ error: 'Agent Coder requires YAML frontmatter.' });

  expect(
    await (await f.send('/api/subagent-files/rename', { ...place, to: 'Builder' })).json(),
  ).toMatchObject({ name: 'Builder' });
  expect((await f.send('/api/subagent-files/rename', { ...place, to: '../up' })).status).toBe(400);
  expect((await f.send('/api/subagent-files/remove', { ...place, name: 'Builder' })).status).toBe(
    200,
  );
  expect((await files()).files).toMatchObject([{ scope: 'global', name: 'Coder' }]);

  for (const project of [f.root, '/unavailable'])
    expect(
      (await f.send('/api/subagent-files/create', { ...place, project, text: agent('Ours') }))
        .status,
    ).toBe(400);

  expect((await f.read('/api/subagent-files?project=/unavailable')).status).toBe(400);
  expect(
    (await f.send('/api/subagent-files', { ...place, name: '../Coder', text: agent('x') })).status,
  ).toBe(400);
});

test("reads and saves a project's AGENTS.md, for the owner's projects only", async () => {
  const f = await fixture();
  const path = `/api/project-instructions?project=${encodeURIComponent(f.project)}`;

  expect(await (await f.read(path)).json()).toMatchObject({
    name: 'AGENTS.md',
    path: join(f.project, 'AGENTS.md'),
    state: 'missing',
    writable: true,
  });

  // A project with only a CLAUDE.md has that loaded, which the page says before a save replaces it.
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
