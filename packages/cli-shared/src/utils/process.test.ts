import { afterEach, beforeEach, describe, expect, it, jest, mock } from 'bun:test';

import { advanceTime } from '../timers.fixture';
import type { RunningProcess } from '../types/common';

const identity = { started: 'fixture', present: true };

await mock.module('./process-owner', () => ({
  readProcessOwner: async (pid: number) => ({
    pid,
    started: identity.present ? identity.started : '',
  }),
  ownsProcess: async (owner: { started: string }) =>
    identity.present && owner.started === identity.started,
  isRunning: () => identity.present,
}));

await mock.module('@visor/cli-shared/utils/shell', () => ({
  runCapture: mock(),
}));

const { filterByPortRange, parseLsofOutput } = await import('@visor/cli-shared/utils/process');

describe('parseLsofOutput', () => {
  it('parses typical lsof LISTEN lines', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
node      12346 user   23u  IPv4 0x1235  0t0  TCP *:4200 (LISTEN)
vite      12347 user   24u  IPv4 0x1236  0t0  TCP *:5173 (LISTEN)`;

    const result = parseLsofOutput(output);

    expect(result).toHaveLength(3);
    expect(result[0].port).toBe(3000);
    expect(result[0].pid).toBe(12345);
    expect(result[0].process).toBe('node');
    expect(result[2].process).toBe('vite');
  });

  it('filters by matchers', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
ruby      12346 user   23u  IPv4 0x1235  0t0  TCP *:3001 (LISTEN)
vite      12347 user   24u  IPv4 0x1236  0t0  TCP *:5173 (LISTEN)`;

    const result = parseLsofOutput(output, ['vite', '^node\\s']);

    expect(result).toHaveLength(2);
    expect(result.find((p) => p.process === 'ruby')).toBeUndefined();
  });

  it('skips non-LISTEN lines', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (ESTABLISHED)
node      12346 user   23u  IPv4 0x1235  0t0  TCP *:3001 (LISTEN)`;

    const result = parseLsofOutput(output);

    expect(result).toHaveLength(1);
    expect(result[0].port).toBe(3001);
  });

  it('handles empty output', () => {
    expect(parseLsofOutput('')).toEqual([]);
  });

  it('deduplicates by port', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
node      12345 user   23u  IPv4 0x1235  0t0  TCP *:3000 (LISTEN)`;

    const result = parseLsofOutput(output);

    expect(result).toHaveLength(1);
  });
});

describe('filterByPortRange', () => {
  const processes: RunningProcess[] = [
    { port: 3000, pid: 1, process: 'node', detail: '' },
    { port: 4200, pid: 2, process: 'node', detail: '' },
    { port: 5173, pid: 3, process: 'vite', detail: '' },
    { port: 8080, pid: 4, process: 'node', detail: '' },
  ];

  it('filters by range correctly', () => {
    const result = filterByPortRange(processes, { min: 3000, max: 5000 });

    expect(result).toHaveLength(2);
    expect(result[0].port).toBe(3000);
    expect(result[1].port).toBe(4200);
  });

  it('returns all when range covers everything', () => {
    const result = filterByPortRange(processes, { min: 1, max: 10000 });

    expect(result).toHaveLength(4);
  });

  it('returns empty when range matches nothing', () => {
    const result = filterByPortRange(processes, { min: 9000, max: 9999 });

    expect(result).toHaveLength(0);
  });
});

describe('getRunningProcesses', () => {
  afterEach(() => {
    mock.restore();
  });

  it('returns empty array when lsof fails', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    mockRunCapture.mockResolvedValue({ exitCode: 1, stdout: '', stderr: '' });

    const { getRunningProcesses } = await import('@visor/cli-shared/utils/process');
    const result = await getRunningProcesses();

    expect(result).toEqual([]);
  });

  it('reports lsof execution errors', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    mockRunCapture.mockResolvedValue({
      exitCode: 127,
      stdout: '',
      stderr: 'lsof: command not found',
    });

    const { getRunningProcesses } = await import('@visor/cli-shared/utils/process');

    await expect(getRunningProcesses()).rejects.toThrow(
      'Unable to inspect running processes: lsof: command not found',
    );
  });

  it('uses partial lsof output when warnings produce a nonzero exit', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    mockRunCapture
      .mockResolvedValueOnce({
        exitCode: 1,
        stdout: 'node 1001 user 22u IPv4 0x1234 0t0 TCP *:3000 (LISTEN)',
        stderr: 'lsof: warning',
      })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '1001 node server.js', stderr: '' });

    const { getRunningProcesses } = await import('@visor/cli-shared/utils/process');
    const result = await getRunningProcesses();

    expect(result).toHaveLength(1);
    expect(result[0].port).toBe(3000);
  });

  it('filters out excluded processes like Chrome and Electron', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    // lsof returns two processes
    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `node      1001 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
node      1002 user   23u  IPv4 0x1235  0t0  TCP *:3001 (LISTEN)`,
      stderr: '',
    });

    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `1001 /usr/local/bin/node /project/node_modules/.bin/vite
1002 /Applications/Google Chrome.app/Contents/Frameworks/Chrome Helper`,
      stderr: '',
    });

    const { getRunningProcesses } = await import('@visor/cli-shared/utils/process');
    const result = await getRunningProcesses();

    expect(result).toHaveLength(1);
    expect(result[0].port).toBe(3000);
    expect(result[0].detail).toBe('(vite dev server)');
  });

  it("leaves Visor's own backend out on a Mac and on Linux, though it runs as bun like a dev server", async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `bun       1001 user   22u  IPv4 0x1234  0t0  TCP 127.0.0.1:3141 (LISTEN)
bun       1002 user   23u  IPv4 0x1235  0t0  TCP *:3000 (LISTEN)
bun       1003 user   24u  IPv4 0x1236  0t0  TCP 127.0.0.1:3142 (LISTEN)`,
      stderr: '',
    });

    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `1001 /Applications/Visor.app/Contents/MacOS/bun /Applications/Visor.app/Contents/Resources/app/server/shared-backend.js
1002 /Users/owner/.bun/bin/bun run dev
1003 /opt/visor-desktop/bin/bun /opt/visor-desktop/Resources/app/server/shared-backend.js`,
      stderr: '',
    });

    const { getRunningProcesses } = await import('@visor/cli-shared/utils/process');

    expect((await getRunningProcesses(['bun'])).map(({ port }) => port)).toEqual([3000]);
  });

  it('uses custom matchers', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    // lsof call
    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `ruby      2001 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)`,
      stderr: '',
    });
    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: '2001 ruby /app/server.rb',
      stderr: '',
    });

    const { getRunningProcesses } = await import('@visor/cli-shared/utils/process');
    const result = await getRunningProcesses(['ruby']);

    expect(result).toHaveLength(1);
    expect(result[0].port).toBe(3000);
    expect(result[0].process).toBe('ruby');
  });
});

describe('detectProcessDetail', () => {
  // detectProcessDetail is private, but it's exercised through getRunningProcesses.
  // We test its logic indirectly by checking the detail field.
  afterEach(() => {
    mock.restore();
  });

  const makeProcessTest = (cmdLine: string, expectedDetail: string) => async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `node      5001 user   22u  IPv4 0x1234  0t0  TCP *:5000 (LISTEN)`,
      stderr: '',
    });
    mockRunCapture.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `5001 ${cmdLine}`,
      stderr: '',
    });

    const { getRunningProcesses } = await import('@visor/cli-shared/utils/process');
    const result = await getRunningProcesses();

    expect(result).toHaveLength(1);
    expect(result[0].detail).toBe(expectedDetail);
  };

  it(
    'detects node debugger (--inspect)',
    makeProcessTest('/usr/local/bin/node --inspect /project/dist/main.js', '(node debugger)'),
  );
  it(
    'detects node debugger (--debug)',
    makeProcessTest('/usr/local/bin/node --debug /project/dist/main.js', '(node debugger)'),
  );
  it(
    'detects vite',
    makeProcessTest('/usr/local/bin/node /project/node_modules/.bin/vite', '(vite dev server)'),
  );
  it(
    'detects nest',
    makeProcessTest('/usr/local/bin/node /project/node_modules/.bin/nest start', '(nest cli)'),
  );
  it(
    'detects next',
    makeProcessTest('/usr/local/bin/node /project/node_modules/.bin/next dev', '(next.js)'),
  );
  it(
    'detects webpack',
    makeProcessTest(
      'node /project/node_modules/webpack-dev-server/bin/webpack',
      '(webpack dev server)',
    ),
  );
  it('detects nodemon', makeProcessTest('/usr/local/bin/nodemon server.js', '(nodemon)'));
  it(
    'detects script name when no known tool matches',
    makeProcessTest('/usr/local/bin/node /app/server.js', '(server.js)'),
  );
  it('returns empty when no match', makeProcessTest('/usr/local/bin/node', ''));
});

describe('killProcess', () => {
  beforeEach(() => {
    identity.started = 'fixture';
    identity.present = true;
  });

  afterEach(() => jest.useRealTimers());

  it('returns as soon as SIGTERM terminates the process', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const command = runCapture as ReturnType<typeof mock>;

    command.mockReset().mockImplementation(async () => {
      identity.present = false;

      return { exitCode: 0, stdout: '', stderr: '' };
    });

    const { killProcess } = await import('@visor/cli-shared/utils/process');

    jest.useFakeTimers();

    const completed = killProcess(12345);

    await advanceTime(0);
    expect(await completed).toEqual({ ok: true, data: { method: 'killed' } });
    expect(command).toHaveBeenCalledTimes(1);
  });

  it('allows graceful termination before escalating to SIGKILL', async () => {
    jest.useFakeTimers();

    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const command = runCapture as ReturnType<typeof mock>;

    command.mockReset().mockImplementation(async (_command: string, args: string[]) => {
      if (args[0] === '-9') identity.present = false;

      return { exitCode: 0, stdout: '', stderr: '' };
    });

    const { killProcess } = await import('@visor/cli-shared/utils/process');
    const completed = killProcess(12345);

    await advanceTime(2_000);
    expect(await completed).toEqual({ ok: true, data: { method: 'force killed' } });
    expect(command.mock.calls.some(([, args]) => args[0] === '-9')).toBe(true);
  });

  it('does not signal a new process that reused the PID during termination', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const command = runCapture as ReturnType<typeof mock>;

    command.mockReset().mockImplementation(async () => {
      identity.started = 'replacement';

      return { exitCode: 0, stdout: '', stderr: '' };
    });

    const { killProcess } = await import('@visor/cli-shared/utils/process');

    jest.useFakeTimers();

    const completed = killProcess(12345);

    await advanceTime(1_000);
    expect(await completed).toEqual({ ok: true, data: { method: 'killed' } });
    expect(command).toHaveBeenCalledTimes(1);
  });

  it('reports failure when the owned process survives every signal', async () => {
    jest.useFakeTimers();

    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const command = runCapture as ReturnType<typeof mock>;

    command.mockReset().mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' });

    const { killProcess } = await import('@visor/cli-shared/utils/process');
    const completed = killProcess(12345);

    await advanceTime(3_000);
    expect(await completed).toEqual({ ok: false, error: 'Failed to kill process 12345' });
  });
});
