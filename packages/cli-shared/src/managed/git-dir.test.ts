import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ManagedCommand } from '@visor/shared/managed-protocol';
import { execa } from 'execa';

import { managedReply } from './cli';
import type { ManagedProvider } from './provider';

const provider: ManagedProvider = {
  name: 'test',
  services: [{ id: 'web', kind: 'client', dependencies: [], setupFiles: [] }],
  phone: async () => ({ service: 'web', command: 'true', args: [] }),
  launches: () => [],
};

const select = async () => provider;
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

// A worktree whose repository has gone, so its `.git` file points at nothing.
const orphanedWorktree = async (root: string) => {
  const source = join(root, 'source');
  const workspace = join(root, 'orphan');

  await execa('git', ['init', '--quiet', '--initial-branch=main', source]);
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
  await execa('git', ['-C', source, 'worktree', 'add', '--quiet', '-b', 'orphan', workspace]);
  await rm(source, { recursive: true, force: true });

  return workspace;
};

// Folders visor can't have started anything in: gone, plain, and cut off from their repository.
const folders = async () => {
  const root = await mkdtemp(join(tmpdir(), 'managed-git-dir-'));

  roots.push(root);
  await mkdir(join(root, 'plain'));

  return {
    missing: join(root, 'missing'),
    plain: join(root, 'plain'),
    orphaned: await orphanedWorktree(root),
  };
};

// Read as the app reads it: a JSON reply, not one command's typed answer.
const reply = (command: ManagedCommand, input: object): Promise<unknown> =>
  managedReply(select, command, input);

it('answers that nothing runs in a folder that is gone or not a worktree', async () => {
  for (const [kind, workspace] of Object.entries(await folders())) {
    expect({ kind, reply: await reply('stop', { workspace }) }).toEqual({
      kind,
      reply: { ok: true, result: { stopped: 0 } },
    });
    expect({ kind, reply: await reply('remove', { workspace }) }).toEqual({
      kind,
      reply: { ok: true, result: { removed: true } },
    });
    expect({ kind, reply: await reply('status', { workspace }) }).toEqual({
      kind,
      reply: { ok: true, result: { running: false, phone: [], services: [] } },
    });
  }
});

it("refuses to start anything there with a sentence, not Git's error", async () => {
  const { missing, plain, orphaned } = await folders();

  const refusals = {
    [missing]: `There's no folder at ${missing}.`,
    [plain]: `${plain} isn't a Git worktree, so visor can't manage services there.`,
    [orphaned]: `${orphaned} isn't a Git worktree, so visor can't manage services there.`,
  };

  for (const [workspace, error] of Object.entries(refusals)) {
    for (const [command, input] of [
      ['start', { workspace, services: ['web'] }],
      ['restart', { workspace }],
      ['phone', { workspace, service: 'web' }],
    ] as const)
      expect({ command, reply: await reply(command, input) }).toEqual({
        command,
        reply: { ok: false, error },
      });
  }
});

it('refuses to prepare from a folder that is not a repository, or over one', async () => {
  const { missing, plain, orphaned } = await folders();
  const root = join(orphaned, '..');
  const prepare = { root, branch: 'ticket', setupFiles: [] };

  expect(await reply('prepare', { ...prepare, sourceRepo: missing, name: 'fresh' })).toEqual({
    ok: false,
    error: `${missing} isn't a Git repository.`,
  });
  expect(await reply('prepare', { ...prepare, sourceRepo: plain, name: 'fresh' })).toEqual({
    ok: false,
    error: `${plain} isn't a Git repository.`,
  });

  await execa('git', ['init', '--quiet', '--initial-branch=main', join(root, 'repo')]);
  expect(
    await reply('prepare', { ...prepare, sourceRepo: join(root, 'repo'), name: 'plain' }),
  ).toEqual({ ok: false, error: `${plain} already exists and isn't a Git worktree.` });
});
