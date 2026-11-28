import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { storeLocalTask } from '~/server/local-tasks/local-tasks.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { carryOverProjectsFolder } from './projects-folder';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

// A profile from before projects: a Projects folder with two repositories, one of them one visor
// has a provider of its own for,
// a worktree checkout of one, which the released list counted as a repository, and a plain folder.
const oldProfile = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-projects-folder-')));
  const folder = join(root, 'development');

  roots.push(root);

  for (const name of ['site', 'claimed'])
    await mkdir(join(folder, name, '.git'), { recursive: true });

  await mkdir(join(folder, 'site-fix'));
  await writeFile(join(folder, 'site-fix', '.git'), `gitdir: ${join(folder, 'site', '.git')}\n`);
  await mkdir(join(folder, 'notes'));

  return { root, folder };
};

// visor claims one repository with a provider of its own, and the rest with its generic one.
const repositoryProvider = async (path: string) =>
  path.endsWith('/claimed') ? { id: 'outside', generic: false } : { id: 'generic', generic: true };

const open = (root: string, settings: ReturnType<typeof createMemorySettings>) =>
  openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') },
    settings,
    repositoryProvider,
    modelOptions: createFixtureModels().options,
  });

test("a Projects folder's repositories become projects once, and Jira keeps the claimed one", async () => {
  const { root, folder } = await oldProfile();
  const settings = createMemorySettings({ ...loadConfig({}), projectsFolder: folder });
  let app = await open(root, settings);

  try {
    expect((await app.dashboard()).projects?.map(({ path }) => path)).toEqual([
      join(folder, 'claimed'),
      join(folder, 'site'),
      join(folder, 'site-fix'),
    ]);
    expect((await settings.read()).settings.jiraProjects).toEqual({
      PROJ: [join(folder, 'claimed')],
    });

    // A local task saved with the worktree checkout still has its project.
    await storeLocalTask(app, {
      title: 'Fix it',
      body: '',
      repository: join(folder, 'site-fix'),
    });
    expect(await settings.retiredProjectsFolder()).toBeUndefined();

    // Nothing ties the folder to the projects afterwards: a removed one stays removed.
    await app.projects.removeProject({ path: join(folder, 'site') });
    await app.close();
    app = await open(root, settings);

    expect((await app.dashboard()).projects?.map(({ path }) => path)).toEqual([
      join(folder, 'claimed'),
      join(folder, 'site-fix'),
    ]);
  } finally {
    await app.close();
  }
});

test('a linked Jira repository outside the folder becomes a project too, and stays linked', async () => {
  const { root, folder } = await oldProfile();
  const jira = join(root, 'elsewhere');

  await mkdir(join(jira, '.git'), { recursive: true });

  const settings = createMemorySettings({
    ...loadConfig({}),
    projectsFolder: folder,
    jiraProjects: { PROJ: [jira] },
  });

  const app = await open(root, settings);

  try {
    expect((await app.dashboard()).projects?.map(({ path }) => path)).toEqual([
      join(folder, 'claimed'),
      jira,
      join(folder, 'site'),
      join(folder, 'site-fix'),
    ]);
    expect((await settings.read()).settings.jiraProjects).toEqual({ PROJ: [jira] });
  } finally {
    await app.close();
  }
});

test('a missing Projects folder carries nothing over, and the folder still goes from settings', async () => {
  const { root } = await oldProfile();
  const settings = createMemorySettings({ ...loadConfig({}), projectsFolder: join(root, 'gone') });
  const app = await open(root, settings);

  try {
    expect((await app.dashboard()).projects).toEqual([]);
    expect(await settings.retiredProjectsFolder()).toBeUndefined();
  } finally {
    await app.close();
  }
});

test("a Jira repository the folder rules refuse isn't carried over, nor kept linked", async () => {
  const { root, folder } = await oldProfile();
  const hidden = join(root, '.dotfiles');

  await mkdir(join(hidden, '.git'), { recursive: true });

  const settings = createMemorySettings({
    ...loadConfig({}),
    projectsFolder: folder,
    jiraProjects: { PROJ: [hidden] },
  });

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') },
    settings,
    home: root,
    modelOptions: createFixtureModels().options,
  });

  try {
    expect((await app.dashboard()).projects?.map(({ path }) => path)).not.toContain(hidden);
    expect((await app.settings.read()).jiraProjects).toBeUndefined();
  } finally {
    await app.close();
  }
});

test('a visor that never answers leaves Jira unset, and only within the time startup allows', async () => {
  const { folder } = await oldProfile();
  const settings = createMemorySettings({ ...loadConfig({}), projectsFolder: folder });
  const asked: string[] = [];

  const includeProjects = async (paths: readonly string[]) =>
    paths.filter((path) => !path.endsWith('-fix'));

  const hung = (path: string) => {
    asked.push(path);

    return new Promise<never>(() => {});
  };

  const started = Date.now();

  await carryOverProjectsFolder(settings, { includeProjects }, hung, { lookFor: 200 });

  expect(Date.now() - started).toBeLessThan(2_000);
  expect((await settings.read()).settings.jiraProjects).toBeUndefined();
  expect(await settings.retiredProjectsFolder()).toBeUndefined();
  // Only projects that were kept are asked about.
  expect(asked.some((path) => path.endsWith('-fix'))).toBe(false);
});
