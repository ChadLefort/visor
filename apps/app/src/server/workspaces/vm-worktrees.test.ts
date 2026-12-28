import { afterEach, expect, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';

import { profilePaths } from '~/server/database/profile-paths';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, WorkspaceDoc } from '~/server/workflow/documents';

import { installPushHook } from './push-hook';
import { skipHooksInOwnVms } from './vm-worktrees';

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  });

const setup = async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-vm-worktrees-')));
  const source = join(parent, 'source');
  const ran = join(parent, 'ran.txt');
  const hook = join(source, '.git', 'hooks', 'pre-commit');

  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  git(parent, 'init', '-q', '-b', 'main', source);
  git(source, 'commit', '-q', '--allow-empty', '-m', 'init');
  await Bun.write(hook, `#!/bin/sh\ntouch "${ran}"\n`);
  await chmod(hook, 0o755);

  const worktree = (name: string) => {
    const path = join(parent, name);

    git(source, 'worktree', 'add', '-q', '-b', name, path);

    return path;
  };

  const runsHook = async (path: string) => {
    await rm(ran, { force: true });
    expect(git(path, 'commit', '-q', '--allow-empty', '-m', 'fix').exitCode).toBe(0);

    return Bun.file(ran).exists();
  };

  return { parent, source, worktree, runsHook };
};

test('worktrees that tickets already have in a VM stop running hooks when Visor starts', async () => {
  const { parent, source, worktree, runsHook } = await setup();
  const storage = new MemoryStorage();

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [source] },
    database: join(parent, 'profile', 'state.sqlite'),
  };

  const { pushPasses: passes } = profilePaths(config.database);

  const open = () =>
    openFixtureApplication({ config, storage, modelOptions: createFixtureModels().options });

  const app = await open();

  const ticket = async (key: string, mode: WorkspaceRuntime) => {
    const workspace = worktree(key);

    await app.jira.createTicket({ key, summary: key, description: '', workspaceRuntime: mode });

    const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
    const id = board?.tickets[key];

    if (!id) throw new Error(`Missing ${key}.`);

    await app.harness.commit(async (tx) => {
      const placed = { sourceRepo: source, workspace, branch: key, mode };

      Object.assign(await tx.doc(WorkspaceDoc, id), placed);
    }, BACKGROUND_CONTEXT);

    await installPushHook(workspace, { passes, inVm: false });

    return workspace;
  };

  const inVm = await ticket('PROJ-1', 'vm');
  const here = await ticket('PROJ-2', 'host');

  expect(await runsHook(inVm)).toBe(true);

  const keepStorage = spyOn(storage, 'close').mockResolvedValue();

  await app.close();
  keepStorage.mockRestore();

  const reopened = await open();

  cleanups.push(() => reopened.close());

  expect(await runsHook(inVm)).toBe(false);
  expect(await runsHook(here)).toBe(true);
});

test('a worktree whose own VM shares its folder skips hooks, unlike one whose VM has a copy', async () => {
  const { parent, source, worktree, runsHook } = await setup();
  const passes = join(parent, 'passes');
  const vm = { name: 'vm', running: false, network: '', image: '', desktop: false };
  const shared = worktree('shared');
  const prepared = worktree('prepared');
  const copied = worktree('copied');

  git(source, 'remote', 'add', 'origin', source);
  await installPushHook(prepared, { passes, inVm: false });
  expect(await runsHook(prepared)).toBe(true);

  await skipHooksInOwnVms(async () => [
    { ...vm, folder: shared, clone: false },
    { ...vm, folder: prepared, clone: false },
    { ...vm, folder: copied, clone: true },
    { ...vm, folder: source, clone: false },
  ]);

  expect(await runsHook(shared)).toBe(false);
  expect(await runsHook(prepared)).toBe(false);
  expect(git(prepared, 'push', 'origin', 'HEAD:main').stderr.toString()).toContain(
    'Visor never pushes the default branch',
  );
  expect(await runsHook(copied)).toBe(true);
  expect(await runsHook(source)).toBe(true);
});
