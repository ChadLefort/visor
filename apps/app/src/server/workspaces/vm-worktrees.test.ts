import { afterEach, expect, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import type { Vm } from '@visor/shared/vms/vm-protocol';
import { eventually } from '@visor/testing/eventually.fixture';

import { profilePaths } from '~/server/database/profile-paths';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import { BoardDoc, WorkspaceDoc } from '~/server/workflow/documents';

import { installPushHook } from './push-hook';
import { sharesWithVm } from './vm-worktrees';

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

const opening = (
  { parent, source, worktree }: Awaited<ReturnType<typeof setup>>,
  vmVisors?: ApplicationOptions['vmVisors'],
) => {
  const storage = new MemoryStorage();

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [source] },
    database: join(parent, 'profile', 'state.sqlite'),
  };

  const { pushPasses: passes } = profilePaths(config.database);

  const open = () =>
    openFixtureApplication({
      config,
      storage,
      modelOptions: createFixtureModels().options,
      ...(vmVisors ? { vmVisors } : {}),
    });

  const ticketIn = (app: Application) => async (key: string, mode: WorkspaceRuntime) => {
    const workspace = worktree(key);

    await app.jira.createTicket({ key, summary: key, description: '' });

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

  return { storage, passes, open, ticketIn };
};

test('worktrees that tickets already have in a VM stop running hooks when Visor starts', async () => {
  const repository = await setup();
  const { runsHook } = repository;
  const { storage, open, ticketIn } = opening(repository);
  const app = await open();
  const ticket = ticketIn(app);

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

test('a worktree stops running hooks once a VM shares it, also one made while Visor runs', async () => {
  const repository = await setup();
  const { parent, source, worktree, runsHook } = repository;
  const vm = { name: 'vm', running: false, network: '', image: '', desktop: false };
  const shared = worktree('shared');
  const copied = worktree('copied');
  const later = worktree('later');
  const vms: Vm[] = [];
  const watchers = new Set<() => void>();

  git(source, 'remote', 'add', 'origin', source);
  vms.push(
    { ...vm, folder: shared, clone: false },
    { ...vm, folder: copied, clone: true },
    { ...vm, folder: source, clone: false },
  );

  const { passes, open, ticketIn } = opening(repository, {
    vms: async () => [...vms],
    watch: (changed) => ({ start: () => void watchers.add(changed), close: () => {} }),
  });

  await installPushHook(shared, { passes, inVm: false });
  expect(await runsHook(shared)).toBe(true);

  const app = await open();

  cleanups.push(() => app.close());

  await eventually(async () => !(await runsHook(shared)));
  expect(git(shared, 'push', 'origin', 'HEAD:main').stderr.toString()).toContain(
    'Visor never pushes the default branch',
  );
  expect(await runsHook(copied)).toBe(true);
  expect(await runsHook(later)).toBe(true);

  const ticket = await ticketIn(app)('PROJ-1', 'host');

  expect(await runsHook(ticket)).toBe(true);

  vms.push({ ...vm, folder: later, clone: false }, { ...vm, folder: parent, clone: false });

  for (const changed of watchers) changed();

  await eventually(async () => !(await runsHook(later)) && !(await runsHook(ticket)));
  expect(await runsHook(source)).toBe(true);
});

test('a devvm too old for Visor can still say which worktrees a VM shares', async () => {
  const shared = { folder: '/shared', clone: false } as Vm;

  const vms = async (_?: AbortSignal, { anyVersion = false } = {}) => {
    if (!anyVersion) throw new Error('Visor needs a newer devvm');

    return [shared];
  };

  expect(await sharesWithVm('/shared', vms)).toBe(true);
  expect(await sharesWithVm('/other', vms)).toBe(false);
});
