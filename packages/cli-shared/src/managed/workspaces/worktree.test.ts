import { afterEach, expect, it } from 'bun:test';
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ManagedRequests } from '@visor/shared/cli/managed-protocol';
import { execa } from 'execa';

import type { ManagedProvider } from '../provider';
import { prepare } from './worktree';

const provider: ManagedProvider = { name: 'test', services: [], launches: () => [] };

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const repository = async () => {
  const root = await mkdtemp(join(tmpdir(), 'managed-worktree-'));
  const source = join(root, 'source');
  const hooks = join(root, 'hooks');

  roots.push(root);
  await mkdir(hooks);
  await writeFile(join(hooks, 'post-checkout'), '#!/bin/sh\ntouch "$PWD/hook-ran"\n');
  await chmod(join(hooks, 'post-checkout'), 0o755);
  await execa('git', ['init', '--quiet', '--initial-branch=main', source]);
  await execa('git', ['-C', source, 'config', 'core.hooksPath', hooks]);
  await execa('git', [
    '-C',
    source,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '--quiet',
    '--allow-empty',
    '-m',
    'start',
  ]);

  return { root, source };
};

const ran = (workspace: string) =>
  access(join(workspace, 'hook-ran')).then(
    () => true,
    () => false,
  );

it.each([
  ['container', false],
  ['host', true],
] as const)('a %s worktree runs the repo checkout hooks: %s', async (mode, hooked) => {
  const { root, source } = await repository();

  const { workspace } = await prepare(provider, {
    sourceRepo: source,
    root: join(root, 'worktrees'),
    name: `change-${mode}`,
    branch: `change-${mode}`,
    setupFiles: [],
    mode,
  });

  expect(await ran(workspace)).toBe(hooked);
});

it('reuses the requested branch without overwriting its setup files', async () => {
  const { root, source } = await repository();

  const input = {
    sourceRepo: source,
    root: join(root, 'worktrees'),
    name: 'change',
    branch: 'change',
    setupFiles: ['.env'],
    mode: 'container' as const,
  };

  await writeFile(join(source, '.env'), 'source');

  const first = await prepare(provider, input);

  await writeFile(join(first.workspace, '.env'), 'worktree');

  const reused = await prepare(provider, input);

  expect(first.created).toBe(true);
  expect(first.copied).toEqual(['.env']);
  expect(reused).toMatchObject({
    workspace: first.workspace,
    baseCommit: first.baseCommit,
    created: false,
    copied: [],
  });
  expect(await readFile(join(reused.workspace, '.env'), 'utf8')).toBe('worktree');
});

it('never writes a setup file through a link the branch tracks in its place', async () => {
  const { root, source } = await repository();

  await writeFile(join(root, 'leak'), 'secret');
  await symlink('../leak', join(source, '.env'));
  await execa('git', ['-C', source, 'add', '.env']);
  await execa('git', [
    '-C',
    source,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '--quiet',
    '-m',
    'link',
  ]);

  const prepared = await prepare(provider, {
    sourceRepo: source,
    root: join(root, 'worktrees'),
    name: 'change',
    branch: 'change',
    setupFiles: ['.env'],
    mode: 'container' as const,
  });

  expect(prepared.copied).toEqual([]);
  expect(await Bun.file(join(root, 'worktrees', 'leak')).exists()).toBe(false);
});

it('rejects an existing worktree on another branch before copying setup files', async () => {
  const { root, source } = await repository();

  const input = {
    sourceRepo: source,
    root: join(root, 'worktrees'),
    name: 'change',
    branch: 'change',
    setupFiles: [],
    mode: 'container' as const,
  };

  const { workspace } = await prepare(provider, input);

  await writeFile(join(source, '.env'), 'source');
  await expect(
    prepare(provider, { ...input, branch: 'different', setupFiles: ['.env'] }),
  ).rejects.toThrow(`${workspace} already exists on a different branch.`);
  await expect(access(join(workspace, '.env'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it("a clone's project can have any folder name, branch and default branch", async () => {
  const { root, source } = await repository();
  const project = join(root, 'my project');

  await execa('git', ['-C', source, 'branch', '-m', 'main', 'fix/a+b@2']);
  await rename(source, project);

  const prepared = await prepare(
    provider,
    ManagedRequests.prepare.parse({
      sourceRepo: project,
      root,
      name: 'my project',
      branch: 'fix/a+b@2',
      mode: 'vm',
      clone: true,
    }),
  );

  expect(prepared).toEqual({
    workspace: project,
    branch: 'fix/a+b@2',
    created: false,
    copied: [],
  });
});
