import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

// Pi fork storage in a folder of the test's own, and a repository that can become a project.
const open = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-fork-projects-')));
  const site = join(root, 'site');

  roots.push(root);
  await mkdir(join(site, '.git'), { recursive: true });

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') },
    modelOptions: createFixtureModels().options,
    home: root,
    piForkRoot: join(root, 'forks', 'pi-sessions'),
  });

  return { app, root, site };
};

const look = (path: string) => ({ path, name: 'site', color: 'default', icon: 'auto' }) as const;

it('keeps Pi fork storage out of projects and their worktree directories, as they come and go', async () => {
  const { app, root, site } = await open();

  try {
    await app.piFork();

    // A project, then a worktree folder of its own, added after the first fork.
    await app.projects.addProject({ path: site });
    await app.piFork();
    await app.projects.editProject({ ...look(site), worktreeFolder: join(root, 'forks') });
    await expect(app.piFork()).rejects.toThrow('Pi fork storage must be outside checkouts');

    // Moving the worktrees elsewhere lets forks go on, with no restart.
    await app.projects.editProject({ ...look(site), worktreeFolder: join(root, 'worktrees') });
    await app.piFork();
  } finally {
    await app.close();
  }
});

it('refuses fork storage inside a project from the start', async () => {
  const { app, root } = await open();

  await mkdir(join(root, 'forks', '.git'), { recursive: true });

  try {
    await app.projects.addProject({ path: join(root, 'forks') });
    await expect(app.piFork()).rejects.toThrow('Pi fork storage must be outside checkouts');
  } finally {
    await app.close();
  }
});
