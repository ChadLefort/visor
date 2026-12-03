import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ManagedCommand } from '@visor/shared/cli/managed-protocol';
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

const directories = async () => {
  const root = await mkdtemp(join(tmpdir(), 'managed-git-dir-'));

  roots.push(root);
  await mkdir(join(root, 'plain'));

  return {
    missing: join(root, 'missing'),
    plain: join(root, 'plain'),
    orphaned: await orphanedWorktree(root),
  };
};

const reply = (command: ManagedCommand, input: object): Promise<unknown> =>
  managedReply(select, command, input);

it('answers that nothing runs in a directory that is gone or not a worktree', async () => {
  for (const [kind, workspace] of Object.entries(await directories())) {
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
  const { missing, plain, orphaned } = await directories();

  const refusals = {
    [missing]: `There's no directory at ${missing}.`,
    [plain]: `${plain} isn't a Git worktree, so visor can't manage services there.`,
    [orphaned]: `${orphaned} isn't a Git worktree, so visor can't manage services there.`,
  };

  for (const [workspace, error] of Object.entries(refusals)) {
    for (const [command, input] of [
      ['start', { workspace, services: ['web'] }],
      ['restart', { workspace }],
      ['phone', { workspace, service: 'web' }],
    ] as const) {
      expect({ command, reply: await reply(command, input) }).toEqual({
        command,
        reply: { ok: false, error },
      });
    }
  }
});

it('refuses to prepare from a directory that is not a repository, or over one', async () => {
  const { missing, plain, orphaned } = await directories();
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
