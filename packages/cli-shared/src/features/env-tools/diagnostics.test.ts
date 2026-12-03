import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import type { Mock } from 'bun:test';

await mock.module('@visor/cli-shared/process/shell', () => ({
  runCapture: mock(),
}));

const { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { dirname, join } = await import('node:path');
const { runAllDiagnostics } = await import('@visor/cli-shared/features/env-tools/diagnostics');
const { runCapture } = await import('@visor/cli-shared/process/shell');

type CommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

type CommandHandlers = Partial<Record<string, (args: string[]) => CommandResult>>;

const mockDiagnostics = (handlers: CommandHandlers = {}) => {
  (runCapture as Mock<typeof runCapture>).mockImplementation(
    async (cmd: string, args: string[] = []) => {
      const handler = handlers[cmd];

      if (handler) return handler(args);

      if (cmd === 'node') return { exitCode: 0, stdout: 'v20.0.0', stderr: '' };

      if (cmd === 'which') return { exitCode: 0, stdout: `/usr/bin/${args[0]}`, stderr: '' };

      if (cmd === 'git') return { exitCode: 0, stdout: '## main', stderr: '' };

      if (cmd === 'pg_isready') return { exitCode: 0, stdout: '', stderr: '' };

      return { exitCode: 1, stdout: '', stderr: '' };
    },
  );
};

const findCheck = async (label: string, handlers: CommandHandlers = {}) => {
  mockDiagnostics(handlers);

  const results: Awaited<ReturnType<typeof runAllDiagnostics>> = await runAllDiagnostics({
    tools: ['op', 'nx', 'tmux'],
    databaseHost: 'localhost',
  });

  const check = results.find((result) => result.label === label);

  expect(check).toBeDefined();

  if (!check) throw new Error(`Missing check: ${label}`);

  return { check, results };
};

const tempDirs: string[] = [];

const useTempRepo = () => {
  const cwd = mkdtempSync(join(tmpdir(), 'diagnostics-'));

  tempDirs.push(cwd);
  writeFileSync(join(cwd, 'package.json'), '{}');
  spyOn(process, 'cwd').mockReturnValue(cwd);

  return cwd;
};

afterEach(() => {
  mock.restore();
  tempDirs.splice(0).forEach((dir) => {
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('runAllDiagnostics', () => {
  it('checks only shared prerequisites without provider requirements', async () => {
    useTempRepo();
    mockDiagnostics();

    const checks = await runAllDiagnostics();

    expect(checks.map(({ label }) => label)).toEqual(['Node.js', 'Git', 'Dependencies']);
    expect(runCapture).not.toHaveBeenCalledWith('pg_isready', expect.anything());
  });

  it('returns ok for node version within range', async () => {
    const { check, results } = await findCheck('Node.js', {
      node: () => ({ exitCode: 0, stdout: 'v20.11.0', stderr: '' }),
      which: ([tool]) => ({ exitCode: 0, stdout: `/usr/local/bin/${tool}`, stderr: '' }),
      git: () => ({ exitCode: 0, stdout: '## main...origin/main', stderr: '' }),
      pg_isready: () => ({ exitCode: 0, stdout: 'accepting connections', stderr: '' }),
    });

    expect(results.length).toBeGreaterThanOrEqual(7);
    expect(check.status).toBe('ok');
    expect(check.detail).toBe('v20.11.0');
  });

  it('returns error when node is not found', async () => {
    const { check } = await findCheck('Node.js', {
      node: () => ({ exitCode: 1, stdout: '', stderr: 'not found' }),
      which: () => ({ exitCode: 0, stdout: '', stderr: '' }),
      git: () => ({ exitCode: 0, stdout: '', stderr: '' }),
      pg_isready: () => ({ exitCode: 0, stdout: '', stderr: '' }),
    });

    expect(check.status).toBe('error');
    expect(check.detail).toBe('not found');
  });

  it('returns warn when a global tool is missing', async () => {
    const [tmuxCheck, opCheck] = await Promise.all([
      findCheck('tmux', {
        which: ([tool]) => {
          if (tool === 'tmux') return { exitCode: 1, stdout: '', stderr: '' };

          return { exitCode: 0, stdout: `/usr/local/bin/${tool}`, stderr: '' };
        },
      }),
      findCheck('op'),
    ]);

    expect(tmuxCheck.check.status).toBe('warn');
    expect(tmuxCheck.check.detail).toBe('not installed');
    expect(opCheck.check.status).toBe('ok');
  });

  it('parses git dirty state', async () => {
    const { check } = await findCheck('Git', {
      git: () => ({
        exitCode: 0,
        stdout: '## feature/test...origin/feature/test [ahead 2]\n M src/index.ts\n?? new-file.ts',
        stderr: '',
      }),
    });

    expect(check.status).toBe('warn');
    expect(check.detail).toContain('feature/test');
    expect(check.detail).toContain('2 uncommitted');
    expect(check.detail).toContain('2 ahead');
  });

  it('returns error when database is not reachable', async () => {
    const { check } = await findCheck('PostgreSQL', {
      pg_isready: () => ({ exitCode: 2, stdout: '', stderr: 'no response' }),
    });

    expect(check.status).toBe('error');
    expect(check.detail).toBe('not reachable');
  });

  it('returns ok with npx fallback when which fails but npx succeeds', async () => {
    const { check } = await findCheck('nx', {
      which: ([tool]) => {
        if (tool === 'nx') return { exitCode: 1, stdout: '', stderr: '' };

        return { exitCode: 0, stdout: '/usr/bin/test', stderr: '' };
      },
      npx: ([tool]) => {
        if (tool === 'nx') return { exitCode: 0, stdout: '19.0.0', stderr: '' };

        return { exitCode: 1, stdout: '', stderr: '' };
      },
    });

    expect(check.status).toBe('ok');
    expect(check.detail).toBe('available via npx');
  });

  it('returns warn when pg_isready is not installed', async () => {
    const { check } = await findCheck('PostgreSQL', {
      pg_isready: () => ({ exitCode: 127, stdout: '', stderr: 'command not found' }),
    });

    expect(check.status).toBe('warn');
    expect(check.detail).toBe('pg_isready not installed');
  });

  it('warns when no supported lockfile exists', async () => {
    const cwd = useTempRepo();

    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'npm@10.0.0' }));

    const { check } = await findCheck('Dependencies');

    expect(check).toEqual({
      label: 'Dependencies',
      status: 'warn',
      detail: 'no supported lockfile found',
    });
  });

  it('warns when node_modules is missing', async () => {
    const cwd = useTempRepo();

    writeFileSync(join(cwd, 'package-lock.json'), '');

    const { check } = await findCheck('Dependencies');

    expect(check).toEqual({
      label: 'Dependencies',
      status: 'warn',
      detail: 'node_modules is missing',
    });
  });

  it.each([
    ['bun.lock', null, 'bun'],
    ['package-lock.json', '.package-lock.json', 'npm'],
    ['pnpm-lock.yaml', '.pnpm/lock.yaml', 'pnpm'],
    ['yarn.lock', '.yarn-integrity', 'yarn'],
  ] as const)('reports installed dependencies for %s', async (lockfile, marker, manager) => {
    const cwd = useTempRepo();
    const nodeModules = join(cwd, 'node_modules');

    mkdirSync(nodeModules);
    writeFileSync(join(cwd, lockfile), '');

    if (marker) {
      const markerPath = join(nodeModules, marker);

      mkdirSync(dirname(markerPath), { recursive: true });
      writeFileSync(markerPath, '');
    }

    const { check } = await findCheck('Dependencies');

    expect(check).toEqual({
      label: 'Dependencies',
      status: 'ok',
      detail: `${manager} dependencies installed`,
    });
  });

  it('warns when the lockfile is newer than installed state', async () => {
    const cwd = useTempRepo();
    const nodeModules = join(cwd, 'node_modules');
    const lockfile = join(cwd, 'package-lock.json');
    const marker = join(nodeModules, '.package-lock.json');

    mkdirSync(nodeModules);
    writeFileSync(lockfile, '');
    writeFileSync(marker, '');
    utimesSync(marker, new Date(1000), new Date(1000));
    utimesSync(lockfile, new Date(2000), new Date(2000));

    const { check } = await findCheck('Dependencies');

    expect(check).toEqual({
      label: 'Dependencies',
      status: 'warn',
      detail: 'package-lock.json is newer than installed state',
    });
  });
});
