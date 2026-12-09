import { afterEach, describe, expect, it, vi } from 'bun:test';

import type { ExecResult } from '@visor/cli-shared/process/shell';

import { advanceTime } from '../timers.fixture';
import { filterByPortRange, getRunningProcesses, killProcess, parseLsofOutput } from './process';
import type { RunningProcess } from './process';

const answering =
  (answers: Record<string, Partial<ExecResult>>) =>
  async (command: string): Promise<ExecResult> => ({
    exitCode: 0,
    stdout: '',
    stderr: '',
    ...answers[command],
  });

describe('parseLsofOutput', () => {
  it('parses typical lsof LISTEN lines', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
node      12346 user   23u  IPv4 0x1235  0t0  TCP *:4200 (LISTEN)
vite      12347 user   24u  IPv4 0x1236  0t0  TCP *:5173 (LISTEN)`;

    const result = parseLsofOutput(output, ['node', 'vite']);

    expect(result).toHaveLength(3);
    expect(result[0].port).toBe(3000);
    expect(result[0].pid).toBe(12_345);
    expect(result[0].process).toBe('node');
    expect(result[2].process).toBe('vite');
  });

  it('filters by matchers', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
ruby      12346 user   23u  IPv4 0x1235  0t0  TCP *:3001 (LISTEN)
vite      12347 user   24u  IPv4 0x1236  0t0  TCP *:5173 (LISTEN)`;

    const result = parseLsofOutput(output, ['vite', String.raw`^node\s`]);

    expect(result).toHaveLength(2);
    expect(result.find((p) => p.process === 'ruby')).toBeUndefined();
  });

  it('skips non-LISTEN lines', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (ESTABLISHED)
node      12346 user   23u  IPv4 0x1235  0t0  TCP *:3001 (LISTEN)`;

    const result = parseLsofOutput(output, ['node']);

    expect(result).toHaveLength(1);
    expect(result[0].port).toBe(3001);
  });

  it('handles empty output', () => {
    expect(parseLsofOutput('', ['node'])).toEqual([]);
  });

  it('deduplicates by port', () => {
    const output = `node      12345 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
node      12345 user   23u  IPv4 0x1235  0t0  TCP *:3000 (LISTEN)`;

    const result = parseLsofOutput(output, ['node']);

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
    const result = filterByPortRange(processes, { min: 1, max: 10_000 });

    expect(result).toHaveLength(4);
  });

  it('returns empty when range matches nothing', () => {
    const result = filterByPortRange(processes, { min: 9000, max: 9999 });

    expect(result).toHaveLength(0);
  });
});

describe('getRunningProcesses', () => {
  it('returns empty array when lsof fails', async () => {
    expect(await getRunningProcesses(['node'], answering({ lsof: { exitCode: 1 } }))).toEqual([]);
  });

  it('reports lsof execution errors', async () => {
    await expect(
      getRunningProcesses(
        ['node'],
        answering({ lsof: { exitCode: 127, stderr: 'lsof: command not found' } }),
      ),
    ).rejects.toThrow('Unable to inspect running processes: lsof: command not found');
  });

  it('uses partial lsof output when warnings produce a nonzero exit', async () => {
    const run = answering({
      lsof: {
        exitCode: 1,
        stdout: 'node 1001 user 22u IPv4 0x1234 0t0 TCP *:3000 (LISTEN)',
        stderr: 'lsof: warning',
      },
      ps: { stdout: '1001 node server.js' },
    });

    expect((await getRunningProcesses(['node'], run)).map(({ port }) => port)).toEqual([3000]);
  });

  it('filters out excluded processes like Chrome and Electron', async () => {
    const run = answering({
      lsof: {
        stdout: `node      1001 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)
node      1002 user   23u  IPv4 0x1235  0t0  TCP *:3001 (LISTEN)`,
      },
      ps: {
        stdout: `1001 /usr/local/bin/node /project/node_modules/.bin/vite
1002 /Applications/Google Chrome.app/Contents/Frameworks/Chrome Helper`,
      },
    });

    expect(await getRunningProcesses(['node'], run)).toEqual([
      { port: 3000, pid: 1001, process: 'node', detail: '(vite dev server)' },
    ]);
  });

  it("leaves Visor's own backend out on a Mac and on Linux, though it runs as bun like a dev server", async () => {
    const run = answering({
      lsof: {
        stdout: `bun       1001 user   22u  IPv4 0x1234  0t0  TCP 127.0.0.1:3141 (LISTEN)
bun       1002 user   23u  IPv4 0x1235  0t0  TCP *:3000 (LISTEN)
bun       1003 user   24u  IPv4 0x1236  0t0  TCP 127.0.0.1:3142 (LISTEN)`,
      },
      ps: {
        stdout: `1001 /Applications/Visor.app/Contents/MacOS/bun /Applications/Visor.app/Contents/Resources/app/server/shared-backend.js
1002 /Users/owner/.bun/bin/bun run dev
1003 /opt/visor-desktop/bin/bun /opt/visor-desktop/Resources/app/server/shared-backend.js`,
      },
    });

    expect((await getRunningProcesses(['bun'], run)).map(({ port }) => port)).toEqual([3000]);
  });

  it('uses custom matchers', async () => {
    const run = answering({
      lsof: { stdout: 'ruby      2001 user   22u  IPv4 0x1234  0t0  TCP *:3000 (LISTEN)' },
      ps: { stdout: '2001 ruby /app/server.rb' },
    });

    expect(await getRunningProcesses(['ruby'], run)).toEqual([
      { port: 3000, pid: 2001, process: 'ruby', detail: '' },
    ]);
  });

  it.each([
    ['/usr/local/bin/node --inspect /project/dist/main.js', '(node debugger)'],
    ['/usr/local/bin/node --debug /project/dist/main.js', '(node debugger)'],
    ['/usr/local/bin/node /project/node_modules/.bin/vite', '(vite dev server)'],
    ['/usr/local/bin/node /project/node_modules/.bin/nest start', '(nest cli)'],
    ['/usr/local/bin/node /project/node_modules/.bin/next dev', '(next.js)'],
    ['node /project/node_modules/webpack-dev-server/bin/webpack', '(webpack dev server)'],
    ['/usr/local/bin/nodemon server.js', '(nodemon)'],
    ['/usr/local/bin/node /app/server.js', '(server.js)'],
    ['/usr/local/bin/node', ''],
  ])('describes %s as %j', async (command, detail) => {
    const run = answering({
      lsof: { stdout: 'node      5001 user   22u  IPv4 0x1234  0t0  TCP *:5000 (LISTEN)' },
      ps: { stdout: `5001 ${command}` },
    });

    expect((await getRunningProcesses(['node'], run)).map((found) => found.detail)).toEqual([
      detail,
    ]);
  });
});

const fakeProcess = (
  onSignal: (signal: string, process: { started: string; present: boolean }) => void,
) => {
  const process = { started: 'fixture', present: true };
  const signals: string[] = [];

  return {
    signals,
    system: {
      run: async (_command: string, [signal = '']: string[]) => {
        signals.push(signal);
        onSignal(signal, process);

        return { exitCode: 0, stdout: '', stderr: '' };
      },
      owner: async (pid: number) => ({ pid, started: process.present ? process.started : '' }),
      running: () => process.present,
    },
  };
};

describe('killProcess', () => {
  afterEach(() => vi.useRealTimers());

  it('returns as soon as SIGTERM terminates the process', async () => {
    const { signals, system } = fakeProcess((_signal, process) => {
      process.present = false;
    });

    vi.useFakeTimers();

    const completed = killProcess(12_345, system);

    await advanceTime(0);
    expect(await completed).toEqual({ ok: true, data: { method: 'killed' } });
    expect(signals).toEqual(['-TERM']);
  });

  it('allows graceful termination before escalating to SIGKILL', async () => {
    const { signals, system } = fakeProcess((signal, process) => {
      if (signal === '-9') process.present = false;
    });

    vi.useFakeTimers();

    const completed = killProcess(12_345, system);

    await advanceTime(2000);
    expect(await completed).toEqual({ ok: true, data: { method: 'force killed' } });
    expect(signals).toEqual(['-TERM', '-TERM', '-9']);
  });

  it('does not signal a new process that reused the PID during termination', async () => {
    const { signals, system } = fakeProcess((_signal, process) => {
      process.started = 'replacement';
    });

    vi.useFakeTimers();

    const completed = killProcess(12_345, system);

    await advanceTime(1000);
    expect(await completed).toEqual({ ok: true, data: { method: 'killed' } });
    expect(signals).toEqual(['-TERM']);
  });

  it('reports failure when the owned process survives every signal', async () => {
    const { system } = fakeProcess(() => {});

    vi.useFakeTimers();

    const completed = killProcess(12_345, system);

    await advanceTime(3000);
    expect(await completed).toEqual({ ok: false, error: 'Failed to kill process 12345' });
  });
});
