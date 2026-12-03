import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { Mock } from 'bun:test';

await mock.module('@visor/cli-shared/process/shell', () => ({
  runCapture: mock(),
}));

const { runCapture } = await import('@visor/cli-shared/process/shell');

const { isInsideTmux, tmuxNewWindow, tmuxSplitAndRun } =
  await import('@visor/cli-shared/features/github/tmux');

const originalTmux = process.env.TMUX;

const originalShell = process.env.SHELL;

const originalHerdrEnv = process.env.HERDR_ENV;

const originalHerdrPaneId = process.env.HERDR_PANE_ID;

const restoreEnvValue = (
  key: 'TMUX' | 'SHELL' | 'HERDR_ENV' | 'HERDR_PANE_ID',
  value: string | undefined,
) => {
  if (value !== undefined) {
    process.env[key] = value;

    return;
  }

  delete process.env[key];
};

beforeEach(() => {
  delete process.env.HERDR_ENV;
  delete process.env.HERDR_PANE_ID;
});

afterEach(() => {
  restoreEnvValue('TMUX', originalTmux);
  restoreEnvValue('SHELL', originalShell);
  restoreEnvValue('HERDR_ENV', originalHerdrEnv);
  restoreEnvValue('HERDR_PANE_ID', originalHerdrPaneId);
});

describe('isInsideTmux', () => {
  it.each([
    ['/tmp/tmux-501/default,12345,0', true],
    ['', false],
    [undefined, false],
  ] as const)('returns %s for TMUX=%s', (tmuxValue, expected) => {
    restoreEnvValue('TMUX', tmuxValue);

    expect(isInsideTmux()).toBe(expected);
  });

  it('returns true inside Herdr', () => {
    process.env.HERDR_ENV = '1';

    expect(isInsideTmux()).toBe(true);
  });
});

describe('tmuxSplitAndRun', () => {
  beforeEach(() => {
    mock.clearAllMocks();
    process.env.SHELL = '/bin/zsh';
  });

  it('starts the pane with the command directly and preserves cwd/env', async () => {
    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 0,
      stdout: '%2\n',
      stderr: '',
    });

    const paneId = await tmuxSplitAndRun('npx', ['nx', 'run', 'store-client:dev'], {
      direction: 'v',
      targetPane: '%1',
      cwd: '/repo/apps/store-client',
      env: { FORCE_COLOR: '1', NX_TUI: 'true' },
    });

    expect(paneId).toBe('%2');
    expect(runCapture).toHaveBeenCalledWith('tmux', [
      'split-window',
      '-v',
      '-d',
      '-P',
      '-F',
      '#{pane_id}',
      '-t',
      '%1',
      '-c',
      '/repo/apps/store-client',
      '-e',
      'FORCE_COLOR=1',
      '-e',
      'NX_TUI=true',
      '/bin/sh',
      '-lc',
      "'npx' 'nx' 'run' 'store-client:dev'; exec '/bin/zsh' -l",
    ]);
  });

  it('omits the shell reopen when SHELL is unavailable', async () => {
    process.env.SHELL = '';
    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 0,
      stdout: '%2\n',
      stderr: '',
    });

    await tmuxSplitAndRun('npm', ['run', 'build']);

    expect(runCapture).toHaveBeenCalledWith('tmux', [
      'split-window',
      '-h',
      '-d',
      '-P',
      '-F',
      '#{pane_id}',
      '/bin/sh',
      '-lc',
      "'npm' 'run' 'build'",
    ]);
  });

  it('splits the current Herdr pane and runs the command', async () => {
    process.env.HERDR_ENV = '1';
    process.env.HERDR_PANE_ID = 'w1:p1';
    (runCapture as Mock<typeof runCapture>)
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: JSON.stringify({ result: { pane: { pane_id: 'w1:p2' } } }),
        stderr: '',
      })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' });

    await tmuxSplitAndRun('npm', ['run', 'build'], { direction: 'v' });

    expect(runCapture).toHaveBeenNthCalledWith(1, 'herdr', [
      'pane',
      'split',
      'w1:p1',
      '--direction',
      'down',
      '--no-focus',
    ]);
    expect(runCapture).toHaveBeenNthCalledWith(2, 'herdr', [
      'pane',
      'run',
      'w1:p2',
      "'npm' 'run' 'build'; exec '/bin/zsh' -l",
    ]);
  });

  it.each([
    [{ exitCode: 1, stdout: '', stderr: 'boom' }],
    [{ exitCode: 0, stdout: '   ', stderr: '' }],
  ] as const)('returns null when tmux split cannot provide a pane id', async (commandResult) => {
    (runCapture as Mock<typeof runCapture>).mockResolvedValue(commandResult);

    expect(await tmuxSplitAndRun('npm', ['run', 'build'])).toBeNull();
  });
});

describe('tmuxNewWindow', () => {
  beforeEach(() => {
    mock.clearAllMocks();
    process.env.SHELL = '/bin/zsh';
  });

  it('creates a focused new window with name and holds the pane open', async () => {
    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 0,
      stdout: '@5\n',
      stderr: '',
    });

    const windowId = await tmuxNewWindow('git', ['difftool', '-y', 'main...HEAD'], {
      windowName: 'pr-583-diff',
    });

    expect(windowId).toBe('@5');
    expect(runCapture).toHaveBeenCalledWith('tmux', [
      'new-window',
      '-P',
      '-F',
      '#{window_id}',
      '-n',
      'pr-583-diff',
      '/bin/sh',
      '-lc',
      "'git' 'difftool' '-y' 'main...HEAD'; exec '/bin/zsh' -l",
    ]);
  });

  it('passes -d when select is false, and forwards cwd + env', async () => {
    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 0,
      stdout: '@7\n',
      stderr: '',
    });

    await tmuxNewWindow('nvim', ['README.md'], {
      select: false,
      cwd: '/repo',
      env: { FORCE_COLOR: '1' },
    });

    expect(runCapture).toHaveBeenCalledWith('tmux', [
      'new-window',
      '-P',
      '-F',
      '#{window_id}',
      '-d',
      '-c',
      '/repo',
      '-e',
      'FORCE_COLOR=1',
      '/bin/sh',
      '-lc',
      "'nvim' 'README.md'; exec '/bin/zsh' -l",
    ]);
  });

  it.each([
    [{ holdOpen: false }, { exitCode: 0, stdout: '@9\n', stderr: '' }, "'echo' 'hi'"],
    [{}, { exitCode: 0, stdout: '@9\n', stderr: '' }, "'echo' 'hello'; exec '/bin/zsh' -l"],
  ] as const)(
    'builds the expected shell command for %j',
    async (options, commandResult, shellCommand) => {
      (runCapture as Mock<typeof runCapture>).mockResolvedValue(commandResult);

      const holdOpen = 'holdOpen' in options ? options.holdOpen : undefined;

      if (holdOpen === undefined) process.env.SHELL = '/bin/zsh';

      await tmuxNewWindow('echo', [holdOpen === false ? 'hi' : 'hello'], options);

      expect(runCapture).toHaveBeenCalledWith(
        'tmux',
        expect.arrayContaining(['/bin/sh', '-lc', shellCommand]),
      );
    },
  );

  it('omits the shell reopen when SHELL is unavailable', async () => {
    process.env.SHELL = '';
    (runCapture as Mock<typeof runCapture>).mockResolvedValue({
      exitCode: 0,
      stdout: '@9\n',
      stderr: '',
    });

    await tmuxNewWindow('echo', ['hello']);

    expect(runCapture).toHaveBeenCalledWith('tmux', [
      'new-window',
      '-P',
      '-F',
      '#{window_id}',
      '/bin/sh',
      '-lc',
      "'echo' 'hello'",
    ]);
  });

  it('creates a Herdr tab and runs the command in its root pane', async () => {
    process.env.HERDR_ENV = '1';
    (runCapture as Mock<typeof runCapture>)
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: JSON.stringify({
          result: { root_pane: { pane_id: 'w1:p2' }, tab: { tab_id: 'w1:t2' } },
        }),
        stderr: '',
      })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' });

    await tmuxNewWindow('echo', ['hello'], { windowName: 'hello', select: false, cwd: '/repo' });

    expect(runCapture).toHaveBeenNthCalledWith(1, 'herdr', [
      'tab',
      'create',
      '--cwd',
      '/repo',
      '--label',
      'hello',
      '--no-focus',
    ]);
    expect(runCapture).toHaveBeenNthCalledWith(2, 'herdr', [
      'pane',
      'run',
      'w1:p2',
      "'echo' 'hello'; exec '/bin/zsh' -l",
    ]);
  });

  it.each([
    { exitCode: 1, stdout: '', stderr: 'boom' },
    { exitCode: 0, stdout: '  ', stderr: '' },
  ] as const)(
    'returns null when tmux new-window does not yield a window id',
    async (commandResult) => {
      (runCapture as Mock<typeof runCapture>).mockResolvedValue(commandResult);

      expect(await tmuxNewWindow('echo', ['hi'])).toBeNull();
    },
  );
});
