import { describe, expect, it, mock, spyOn } from 'bun:test';

await mock.module('execa', () => ({
  execa: mock(),
}));

const { runCapture, runForeground, runShell } = await import('@visor/cli-shared/utils/shell');

describe('runCapture', () => {
  it('returns stdout on success', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockResolvedValue({
      exitCode: 0,
      stdout: 'output',
      stderr: '',
    });

    const result = await runCapture('echo', ['hi']);

    expect(result).toEqual({ exitCode: 0, stdout: 'output', stderr: '' });
  });

  it('returns non-zero exit code on failure', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr: 'bad',
    });

    const result = await runCapture('bad', ['cmd']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe('bad');
  });

  it('catches thrown errors', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockRejectedValue(new Error('ENOENT'));

    const result = await runCapture('missing', []);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe('ENOENT');
  });
});

describe('runForeground', () => {
  it('returns 0 on success', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockResolvedValue({ exitCode: 0 });

    const code = await runForeground('node', ['-e', '""']);

    expect(code).toBe(0);
  });

  it('treats SIGINT (130) as clean exit', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockResolvedValue({ exitCode: 130 });

    const code = await runForeground('node', ['-e', '""']);

    expect(code).toBe(0);
  });

  it('returns exit code on failure', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockResolvedValue({ exitCode: 2 });

    const code = await runForeground('bad', ['cmd']);

    expect(code).toBe(2);
  });

  it('passes env and cwd options', async () => {
    const { execa } = await import('execa');
    const mockExeca = execa as ReturnType<typeof mock>;

    mockExeca.mockResolvedValue({ exitCode: 0 });

    await runForeground('cmd', [], { cwd: '/tmp', env: { FOO: 'bar' } });
    expect(mockExeca).toHaveBeenCalledWith('cmd', [], {
      stdio: 'inherit',
      cwd: '/tmp',
      env: expect.objectContaining({ FOO: 'bar' }),
      // Without this execa merges process.env back in, undoing the color normalization.
      extendEnv: false,
      reject: false,
    });
  });

  it('strips NO_COLOR from subprocess env', async () => {
    const { execa } = await import('execa');
    const mockExeca = execa as ReturnType<typeof mock>;

    mockExeca.mockResolvedValue({ exitCode: 0 });

    const previousNoColor = process.env.NO_COLOR;
    const previousForceColor = process.env.FORCE_COLOR;

    process.env.NO_COLOR = '1';
    process.env.FORCE_COLOR = '0';

    try {
      await runForeground('cmd', []);

      const passedEnv = mockExeca.mock.calls[0]?.[2]?.env as NodeJS.ProcessEnv;

      expect(passedEnv.NO_COLOR).toBeUndefined();
      expect(passedEnv.FORCE_COLOR).toBeUndefined();
    } finally {
      if (previousNoColor === undefined) {
        delete process.env.NO_COLOR;
      } else {
        process.env.NO_COLOR = previousNoColor;
      }

      if (previousForceColor === undefined) {
        delete process.env.FORCE_COLOR;
      } else {
        process.env.FORCE_COLOR = previousForceColor;
      }
    }
  });

  it('returns 1 on thrown error', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockRejectedValue(new Error('spawn failed'));

    const stderrWrite = spyOn(process.stderr, 'write').mockImplementation(() => true);

    const code = await runForeground('missing', []);

    expect(code).toBe(1);
    expect(stderrWrite).toHaveBeenCalledWith('runForeground failed: spawn failed\n');

    stderrWrite.mockRestore();
  });
});

describe('runShell', () => {
  it('returns stdout on success', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockResolvedValue({
      exitCode: 0,
      stdout: 'ok',
      stderr: '',
    });

    const result = await runShell('echo ok');

    expect(result).toEqual({ exitCode: 0, stdout: 'ok', stderr: '' });
    expect(execa).toHaveBeenLastCalledWith('echo ok', expect.objectContaining({ shell: true }));
  });

  it('catches thrown errors', async () => {
    const { execa } = await import('execa');

    (execa as ReturnType<typeof mock>).mockRejectedValue(new Error('shell fail'));

    const result = await runShell('bad');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe('shell fail');
  });
});
