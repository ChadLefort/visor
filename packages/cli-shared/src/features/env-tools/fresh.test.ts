import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { Mock } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

await mock.module('@visor/cli-shared/managed/plan', () => ({
  getInstallCommand: mock(),
  getPackageBinaryCommand: mock(),
  getRebuildCommand: mock(),
}));
await mock.module('@visor/cli-shared/process/shell', () => ({
  runCapture: mock(),
}));

const { getPackageBinaryCommand, getInstallCommand, getRebuildCommand } =
  await import('@visor/cli-shared/managed/plan');

const { runCapture } = await import('@visor/cli-shared/process/shell');

const { freshWorkspace, rebuildAfterInstall } =
  await import('@visor/cli-shared/features/env-tools/fresh');

const { acquireWorkspaceProfile } =
  await import('@visor/cli-shared/managed/workspaces/maintenance');

const directories: string[] = [];

const workspace = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fresh-'));

  directories.push(directory);

  return directory;
};

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

beforeEach(() => {
  mock.clearAllMocks();
  (getInstallCommand as Mock<typeof getInstallCommand>).mockReturnValue({
    command: 'pnpm',
    args: ['install'],
    manager: 'pnpm',
  });
  (getPackageBinaryCommand as Mock<typeof getPackageBinaryCommand>).mockReturnValue({
    command: 'pnpm',
    args: ['exec', 'nx', 'reset'],
    manager: 'pnpm',
  });
});

describe('dependency installation', () => {
  it('stops before rebuilding when installation fails', async () => {
    (getInstallCommand as Mock<typeof getInstallCommand>).mockReturnValue({
      command: 'pnpm',
      args: ['install'],
      manager: 'pnpm',
    });
    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr: 'offline',
    });

    expect(await freshWorkspace(await workspace())).toEqual({
      ok: false,
      error: 'pnpm install failed',
    });
    expect(getRebuildCommand).not.toHaveBeenCalled();
  });
});

describe('new worktree post-install', () => {
  it("rebuilds what the workspace's maintenance names, and nothing without any", async () => {
    const cwd = await workspace();

    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 0,
      stdout: '',
      stderr: '',
    });
    (getRebuildCommand as Mock<typeof getRebuildCommand>).mockReturnValue({
      command: 'pnpm',
      args: ['rebuild', 'bcrypt'],
    });

    expect(await rebuildAfterInstall(undefined)(cwd)).toEqual({ ok: true, data: undefined });
    expect(await rebuildAfterInstall(async () => undefined)(cwd)).toEqual({
      ok: true,
      data: undefined,
    });
    expect(runCapture).not.toHaveBeenCalled();

    await rebuildAfterInstall(async () => ({ rebuild: ['bcrypt'] }))(cwd);
    expect(runCapture).toHaveBeenCalledWith(
      'pnpm',
      ['rebuild', 'bcrypt'],
      expect.objectContaining({ cwd }),
    );
  });
});

describe('fresh workspace operation', () => {
  it('does not run maintenance while a managed profile owns the workspace', async () => {
    const cwd = await workspace();

    await mkdir(join(cwd, 'node_modules'));

    const profile = await acquireWorkspaceProfile(cwd);

    expect(profile.ok).toBe(true);

    try {
      expect(await freshWorkspace(cwd)).toEqual({
        ok: false,
        error: expect.stringContaining('dev profiles are running'),
      });
      expect(runCapture).not.toHaveBeenCalled();
      expect(existsSync(join(cwd, 'node_modules'))).toBe(true);
    } finally {
      if (profile.ok) await profile.data();
    }
  });

  it('continues after reset failure and uses its workspace for every step', async () => {
    const cwd = await workspace();

    await writeFile(join(cwd, 'nx.json'), '{}');
    await mkdir(join(cwd, 'node_modules/left-pad'), { recursive: true });
    await mkdir(join(cwd, 'apps/web/node_modules/react/node_modules'), { recursive: true });
    await mkdir(join(cwd, 'apps/web/src'), { recursive: true });
    await mkdir(join(cwd, 'packages/ui/out-tsc'), { recursive: true });
    (runCapture as Mock<typeof runCapture>).mockImplementation(async (_command, args) => ({
      exitCode: args.includes('reset') ? 1 : 0,
      stdout: '',
      stderr: args.includes('reset') ? 'locked' : '',
    }));

    const result = await freshWorkspace(cwd);

    expect(result.ok).toBe(true);
    expect(runCapture).toHaveBeenCalledWith(
      'pnpm',
      ['exec', 'nx', 'reset'],
      expect.objectContaining({ cwd }),
    );
    expect(result.ok && result.data).toContain(
      'pnpm exec nx reset failed: locked (continuing anyway)',
    );
    expect(result.ok && result.data).toEqual(
      expect.arrayContaining([
        'Removed ./node_modules',
        'Removed ./apps/web/node_modules',
        'Removed ./packages/ui/out-tsc',
      ]),
    );
    expect(existsSync(join(cwd, 'node_modules'))).toBe(false);
    expect(existsSync(join(cwd, 'apps/web/node_modules'))).toBe(false);
    expect(existsSync(join(cwd, 'packages/ui/out-tsc'))).toBe(false);
    expect(existsSync(join(cwd, 'apps/web/src'))).toBe(true);
    expect(runCapture).toHaveBeenLastCalledWith(
      'pnpm',
      ['install'],
      expect.objectContaining({ cwd }),
    );
    expect(getRebuildCommand).not.toHaveBeenCalled();
  });

  it('rebuilds only packages required by the provider', async () => {
    const cwd = await workspace();

    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 0,
      stdout: '',
      stderr: '',
    });
    (getRebuildCommand as Mock<typeof getRebuildCommand>).mockReturnValue({
      command: 'pnpm',
      args: ['rebuild', 'bcrypt'],
    });

    const result = await freshWorkspace(cwd, { maintenance: { rebuild: ['bcrypt'] } });

    expect(result.ok).toBe(true);
    expect(runCapture).toHaveBeenLastCalledWith(
      'pnpm',
      ['rebuild', 'bcrypt'],
      expect.objectContaining({ cwd }),
    );
  });

  it('keeps maintenance locked until cancelled children have drained', async () => {
    const cwd = await workspace();
    const controller = new AbortController();
    const pending = Promise.withResolvers<{ exitCode: number; stdout: string; stderr: string }>();
    const installing = Promise.withResolvers<void>();

    (runCapture as Mock<typeof runCapture>).mockImplementation(() => {
      installing.resolve();

      return pending.promise;
    });

    const operation = freshWorkspace(cwd, { signal: controller.signal });

    await installing.promise;
    controller.abort();

    expect(await acquireWorkspaceProfile(cwd)).toEqual({
      ok: false,
      error: expect.stringContaining('maintenance is in progress'),
    });
    pending.resolve({ exitCode: 1, stdout: '', stderr: 'cancelled' });
    expect(await operation).toEqual({ ok: false, error: 'Fresh install cancelled.' });

    const profile = await acquireWorkspaceProfile(cwd);

    expect(profile.ok).toBe(true);

    if (profile.ok) await profile.data();
  });
});
