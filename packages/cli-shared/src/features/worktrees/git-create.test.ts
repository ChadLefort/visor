import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Result } from '@visor/cli-shared/result';

let root: string;
let withPackage: boolean;
let installCode: number;

const copy = mock(async (): Promise<Result> => ({ ok: true, data: undefined }));
const postInstall = mock(async (): Promise<Result> => ({ ok: true, data: undefined }));

const capture = mock(async (command: string, args: string[]) => {
  if (args.includes('checkout')) {
    const target = join(root, 'feature');

    await mkdir(target, { recursive: true });

    if (withPackage) await writeFile(join(target, 'package.json'), '{}');
  }

  return { exitCode: command === 'fixture-install' ? installCode : 0, stdout: '', stderr: '' };
});

await mock.module('@visor/cli-shared/process/shell', () => ({ runCapture: capture }));
await mock.module('@visor/cli-shared/managed/plan', () => ({
  getInstallCommand: () => ({ command: 'fixture-install', args: ['install'] }),
}));
await mock.module('./copy', () => ({ copySetupFiles: copy }));
await mock.module('@visor/cli-shared/managed/proxy/proxy', () => ({
  saveRouting: async () => ({ host: 'feature' }),
}));

const { executeWorktreeCreate } = await import('./git');

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'worktree-create-'));
  withPackage = true;
  installCode = 0;
  capture.mockClear();
  copy.mockReset().mockResolvedValue({ ok: true, data: undefined });
  postInstall.mockReset().mockResolvedValue({ ok: true, data: undefined });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const create = () =>
  executeWorktreeCreate({
    repo: join(root, 'source'),
    worktreesRoot: root,
    name: 'feature',
    selectedRef: 'main',
    scope: 'local',
    postInstall,
  });

it('copies setup files, installs, and runs the post-install step in the created worktree', async () => {
  const result = await create();
  const target = join(root, 'feature');

  expect(result).toEqual({ success: true, targetPath: target, host: 'feature' });
  expect(copy).toHaveBeenCalledWith(join(root, 'source'), target);
  expect(capture).toHaveBeenLastCalledWith('fixture-install', ['install'], { cwd: target });
  expect(postInstall).toHaveBeenCalledWith(target);
});

it('leaves the setup and packages of a worktree for a VM to its VM', async () => {
  const target = join(root, 'feature');

  const result = await executeWorktreeCreate({
    repo: join(root, 'source'),
    worktreesRoot: root,
    name: 'feature',
    selectedRef: 'main',
    scope: 'local',
    runtime: 'vm',
    postInstall,
  });

  expect(result).toEqual({ success: true, targetPath: target });
  expect(copy).not.toHaveBeenCalled();
  expect(capture.mock.calls.every(([command]) => command === 'git')).toBe(true);
  expect(postInstall).not.toHaveBeenCalled();
});

it('does not install or run post-install for a worktree without a package manifest', async () => {
  withPackage = false;

  const result = await create();

  expect(result.success).toBe(true);
  expect(capture.mock.calls.every(([command]) => command === 'git')).toBe(true);
  expect(postInstall).not.toHaveBeenCalled();
});

it.each(['copy', 'install', 'post-install'])(
  'preserves the worktree and reports a %s failure',
  async (phase) => {
    if (phase === 'copy') copy.mockResolvedValue({ ok: false, error: 'copy failed' });

    if (phase === 'install') installCode = 1;

    if (phase === 'post-install') {
      postInstall.mockResolvedValue({ ok: false, error: 'post-install failed' });
    }

    const result = await create();
    const target = join(root, 'feature');
    const message = phase === 'install' ? 'fixture-install install failed' : `${phase} failed`;

    expect(result).toEqual({
      success: false,
      targetPath: target,
      error: `${message}. Worktree remains at ${target}`,
    });

    if (phase !== 'post-install') expect(postInstall).not.toHaveBeenCalled();

    if (phase === 'copy') {
      expect(capture.mock.calls.every(([command]) => command === 'git')).toBe(true);
    }
  },
);
