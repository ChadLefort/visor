import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { Mock } from 'bun:test';

const actualFs = { ...(await import('node:fs/promises')) };

await mock.module('node:fs/promises', async () => ({
  ...actualFs,
  mkdir: mock().mockResolvedValue(undefined),
}));
await mock.module('@visor/cli-shared/process/shell', () => ({
  runCapture: mock(),
}));

const { createBranch, createWorktree, listWorktrees, removeWorktree, validateWorktreeName } =
  await import('@visor/cli-shared/features/worktrees/git');

const { runCapture } = await import('@visor/cli-shared/process/shell');

const { expectOkResult, mockCommandResult } =
  await import('@visor/cli-shared/command-test.fixture');

const mockGitResult = (result: { exitCode: number; stdout: string; stderr: string }) => {
  mockCommandResult(runCapture as Mock<typeof runCapture>, result);
};

beforeEach(() => {
  mock.clearAllMocks();
});

afterEach(() => {
  mock.restore();
});

describe('validateWorktreeName', () => {
  it.each([
    ['', 'Worktree name cannot be empty'],
    ['foo/bar', "Worktree name cannot contain '/'"] as const,
  ])('rejects invalid name %s', async (name, error) => {
    expect(await validateWorktreeName(name)).toBe(error);
  });

  it.each(['my-feature', 'feature-1.0'])('accepts valid branch-like name %s', async (name) => {
    mockGitResult({ exitCode: 0, stdout: name, stderr: '' });

    expect(await validateWorktreeName(name)).toBeNull();
  });

  it('rejects invalid git branch names', async () => {
    mockGitResult({ exitCode: 1, stdout: '', stderr: 'fatal: bad ref name' });

    expect(await validateWorktreeName('bad..name')).toBe('Invalid git branch name: bad..name');
  });
});

describe('listWorktrees', () => {
  it('parses porcelain output correctly', async () => {
    mockGitResult({
      exitCode: 0,
      stdout: [
        'worktree /repo',
        'HEAD abc123',
        'branch refs/heads/main',
        '',
        'worktree /worktrees/feature-1',
        'HEAD def456',
        'branch refs/heads/feature-1',
        '',
        'worktree /worktrees/fix-bug',
        'HEAD 789abc',
        'branch refs/heads/fix-bug',
        '',
      ].join('\n'),
      stderr: '',
    });

    expect(await listWorktrees('/repo', '/worktrees')).toEqual([
      { name: 'feature-1', path: '/worktrees/feature-1', branch: 'feature-1' },
      { name: 'fix-bug', path: '/worktrees/fix-bug', branch: 'fix-bug' },
    ]);
  });

  it('returns empty array when git fails', async () => {
    mockGitResult({ exitCode: 1, stdout: '', stderr: 'fatal: not a git repo' });

    expect(await listWorktrees('/repo', '/worktrees')).toEqual([]);
  });

  it('handles detached HEAD worktrees', async () => {
    mockGitResult({
      exitCode: 0,
      stdout: ['worktree /worktrees/detached', 'HEAD abc123', 'detached', ''].join('\n'),
      stderr: '',
    });

    const result = await listWorktrees('/repo', '/worktrees');

    expect(result).toHaveLength(1);
    expect(result[0].branch).toBe('(detached)');
  });

  it('handles last entry without trailing newline', async () => {
    mockGitResult({
      exitCode: 0,
      stdout: ['worktree /worktrees/my-branch', 'HEAD abc123', 'branch refs/heads/my-branch'].join(
        '\n',
      ),
      stderr: '',
    });

    const result = await listWorktrees('/repo', '/worktrees');

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('my-branch');
  });

  it('skips the main repo worktree', async () => {
    mockGitResult({
      exitCode: 0,
      stdout: ['worktree /repo', 'HEAD abc123', 'branch refs/heads/main', ''].join('\n'),
      stderr: '',
    });

    expect(await listWorktrees('/repo', '/worktrees')).toEqual([]);
  });
});

describe('createWorktree', () => {
  it('creates worktree with existing branch', async () => {
    const success = { exitCode: 0, stdout: '', stderr: '' };

    (runCapture as Mock<typeof runCapture>)
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(success);

    expect(
      expectOkResult(await createWorktree('/repo', '/worktrees/feat', 'feat')),
    ).toBeUndefined();
    expect(runCapture).toHaveBeenNthCalledWith(1, 'git', [
      '-C',
      '/repo',
      '-c',
      'core.hooksPath=/dev/null',
      'worktree',
      'add',
      '--no-checkout',
      '/worktrees/feat',
      'feat',
    ]);
    expect(runCapture).toHaveBeenNthCalledWith(2, 'git', [
      '-C',
      '/worktrees/feat',
      'checkout',
      '-f',
    ]);
  });

  it('creates worktree with new branch from base ref', async () => {
    const success = { exitCode: 0, stdout: '', stderr: '' };

    (runCapture as Mock<typeof runCapture>)
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(success);

    expect(
      expectOkResult(await createWorktree('/repo', '/worktrees/feat', 'feat', 'origin/main')),
    ).toBeUndefined();
    expect(runCapture).toHaveBeenNthCalledWith(1, 'git', [
      '-C',
      '/repo',
      '-c',
      'core.hooksPath=/dev/null',
      'worktree',
      'add',
      '--no-checkout',
      '--no-track',
      '-b',
      'feat',
      '/worktrees/feat',
      'origin/main',
    ]);
    expect(runCapture).toHaveBeenNthCalledWith(2, 'git', [
      '-C',
      '/worktrees/feat',
      'checkout',
      '-f',
    ]);
  });

  it.each([
    [
      { exitCode: 128, stdout: '', stderr: 'fatal: branch already exists' },
      'fatal: branch already exists',
    ],
    [
      { exitCode: 1, stdout: '', stderr: '' },
      'Failed to create worktree at /worktrees/feat from /repo',
    ],
  ] as const)('returns errors for failed worktree creation', async (commandResult, error) => {
    mockGitResult(commandResult);

    const result = await createWorktree('/repo', '/worktrees/feat', 'feat');

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toBe(error);
  });
});

describe('createBranch', () => {
  it('creates a branch from HEAD when no start point given', async () => {
    mockGitResult({ exitCode: 0, stdout: '', stderr: '' });

    expect(expectOkResult(await createBranch('/repo', 'my-feature'))).toBeUndefined();
    expect(runCapture).toHaveBeenCalledWith('git', ['-C', '/repo', 'branch', 'my-feature']);
  });

  it('creates a branch from a specific start point', async () => {
    mockGitResult({ exitCode: 0, stdout: '', stderr: '' });

    expect(
      expectOkResult(await createBranch('/repo', 'my-feature', 'origin/main')),
    ).toBeUndefined();
    expect(runCapture).toHaveBeenCalledWith('git', [
      '-C',
      '/repo',
      'branch',
      '--no-track',
      'my-feature',
      'origin/main',
    ]);
  });

  it.each([
    [
      { exitCode: 128, stdout: '', stderr: 'fatal: a branch named my-feature already exists' },
      'fatal: a branch named my-feature already exists',
    ],
    [{ exitCode: 1, stdout: '', stderr: '' }, 'Failed to create branch'],
  ] as const)('returns errors for failed branch creation', async (commandResult, error) => {
    mockGitResult(commandResult);

    const result = await createBranch('/repo', 'my-feature');

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.error).toBe(error);
  });
});

describe('removeWorktree', () => {
  it('removes worktree successfully', async () => {
    mockGitResult({ exitCode: 0, stdout: '', stderr: '' });

    expect(expectOkResult(await removeWorktree('/repo', '/worktrees/feat'))).toBeUndefined();
    expect(runCapture).toHaveBeenCalledWith('git', [
      '-C',
      '/repo',
      'worktree',
      'remove',
      '/worktrees/feat',
    ]);
  });

  it('passes --force flag when requested', async () => {
    mockGitResult({ exitCode: 0, stdout: '', stderr: '' });

    await removeWorktree('/repo', '/worktrees/feat', true);

    expect(runCapture).toHaveBeenCalledWith('git', [
      '-C',
      '/repo',
      'worktree',
      'remove',
      '--force',
      '/worktrees/feat',
    ]);
  });

  it('returns error on failure', async () => {
    mockGitResult({ exitCode: 1, stdout: '', stderr: 'worktree has uncommitted changes' });

    const result = await removeWorktree('/repo', '/worktrees/feat');

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toBe('worktree has uncommitted changes');
  });
});
