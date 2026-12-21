import { afterEach, beforeEach, expect, it, mock, spyOn } from 'bun:test';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { execa } from 'execa';

import { savedMode } from '../workspaces/saved-mode';
import { prepareVm, removeOwnVm, vmFolderOf } from './vm-workspace';

let root = '';
let worktree = '';

const script = async (name: string, lines: string[]) => {
  const path = join(root, 'bin', name);

  await writeFile(path, ['#!/bin/sh', ...lines, ''].join('\n'));
  await chmod(path, 0o755);
};

const vms = async () =>
  (await readFile(join(root, 'vms'), 'utf8')).split('\n').filter((line) => line.length > 0);

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'vm-workspace-')));
  worktree = join(root, 'trees', 'ticket');

  await mkdir(join(root, 'bin'));
  await writeFile(join(root, 'vms'), '');
  await execa('git', ['init', '--quiet', worktree]);

  const made = singleQuote(join(root, 'vms'));

  await script('devvm', [
    'case "$1" in',
    '  ls)',
    `    entries=$(sed 's/.*/{"name":"devvm-fake","folder":"&","status":"Running"}/' ${made} | paste -sd, -)`,
    `    printf '{"vms":[%s]}' "$entries" ;;`,
    `  --no-input) pwd -P >> ${made} ;;`,
    `  rm) grep -vxF "$(pwd -P)" ${made} > ${made}.next; mv ${made}.next ${made} ;;`,
    'esac',
  ]);

  spyOn(Bun, 'which').mockImplementation((command) => join(root, 'bin', command));
});

afterEach(async () => {
  mock.restore();
  await rm(root, { recursive: true, force: true });
});

it("a worktree's own VM is made once and goes with it, even after devvm already removed it", async () => {
  await prepareVm(worktree);
  await prepareVm(worktree);

  expect(await vms()).toEqual([worktree]);
  expect(await savedMode(worktree)).toBe('vm');

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([]);

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([]);
});

it('a chosen VM is found through a symlink, kept when prepared again and left alone by Remove', async () => {
  const shared = join(root, 'trees');
  const link = join(root, 'link');

  await writeFile(join(root, 'vms'), `${shared}\n`);
  await symlink(shared, link);
  await prepareVm(worktree, link);
  await prepareVm(worktree);

  expect(await vmFolderOf(worktree)).toBe(shared);

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([shared]);
});

it('a chosen VM that is gone or mounts another folder is refused, and nothing is made', async () => {
  const other = join(root, 'other');

  await mkdir(other);
  await expect(prepareVm(worktree, other)).rejects.toThrow('No VM belongs to');

  await writeFile(join(root, 'vms'), `${other}\n`);
  await expect(prepareVm(worktree, other)).rejects.toThrow("that VM can't see it");

  expect(await vms()).toEqual([other]);
  expect(await savedMode(worktree)).toBeUndefined();
});

it('a failed install in the VM shows what the package manager said', async () => {
  await writeFile(join(worktree, 'package.json'), '{}');
  await writeFile(join(worktree, 'package-lock.json'), '{}');
  await script('ssh', ["echo 'npm error lock file is out of date' >&2", 'exit 1']);

  await expect(prepareVm(worktree)).rejects.toThrow(
    'npm ci failed:\nnpm error lock file is out of date',
  );
});

it('a worktree whose VM was made but never became ready still removes it', async () => {
  const made = singleQuote(join(root, 'vms'));

  await writeFile(
    join(root, 'bin', 'devvm-works'),
    await readFile(join(root, 'bin', 'devvm'), 'utf8'),
  );
  await chmod(join(root, 'bin', 'devvm-works'), 0o755);
  await script('devvm', [
    `[ "$1" = --no-input ] && { pwd -P >> ${made}; echo 'the VM never answered' >&2; exit 1; }`,
    'exec "$0-works" "$@"',
  ]);

  await expect(prepareVm(worktree)).rejects.toThrow('the VM never answered');
  expect(await vms()).toEqual([worktree]);

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([]);
});
