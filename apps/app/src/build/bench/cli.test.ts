import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ResultSchema } from './metrics';

// The app's folder, where its scripts run.
const APP = fileURLToPath(new URL('../../..', import.meta.url));
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

it('reports an empty SQLite history through the package command', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bench-report-'));
  const history = join(directory, 'history.sqlite');

  directories.push(directory);
  new Database(history).close();

  const child = Bun.spawn(
    [process.execPath, 'run', '--silent', 'bench:report', '--history', history],
    { cwd: APP, stdout: 'pipe', stderr: 'pipe', env: process.env },
  );

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  expect(code).toBe(0);
  expect(stdout).toContain('No results');
  expect(stderr).toBe('');
});

const runFixture = async (
  args: string[],
  options: { fail?: boolean; invalid?: boolean; busy?: boolean; changed?: boolean } = {},
) => {
  const directory = await mkdtemp(join(tmpdir(), 'bench-cli-'));
  const history = join(directory, 'history.sqlite');

  const original = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

  directories.push(directory);
  await Bun.write(
    join(directory, 'perf/baseline.json'),
    JSON.stringify({
      ...original,
      machine: { ...original.machine, cpu: 'different CPU', bun: 'different Bun' },
      metrics: [
        { name: 'bundle: total js', kind: 'bundle', unit: 'B', value: 100 },
        { name: 'visor: startup', kind: 'visor', unit: 'ms', value: 10 },
      ],
    }),
  );

  const child = Bun.spawn(
    [process.execPath, 'src/build/bench/cli.fixture.ts', ...args, '--history', history],
    {
      cwd: APP,
      env: { ...process.env, BENCH_FIXTURE: JSON.stringify({ root: directory, ...options }) },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  if (code !== 0) throw new Error(stderr);

  return {
    directory,
    history,
    stdout,
    stderr,
    outcome: stdout.includes('OUTCOME:') ? JSON.parse(stdout.split('OUTCOME:')[1]) : undefined,
  };
};

it('saves and records focused runs even when source changes', async () => {
  const { directory, history, outcome } = await runFixture(
    ['bench', '--only', 'bundle', '--record'],
    { changed: true },
  );

  expect(outcome.status).toBe('ok');
  expect(outcome.result.dirty).toBe(true);
  expect(await readdir(join(directory, 'perf/results'))).toHaveLength(1);

  const db = new Database(history, { readonly: true });

  try {
    expect(db.query('SELECT status, dirty FROM runs').get()).toEqual({ status: 'ok', dirty: 1 });
    expect(db.query('SELECT name, value FROM metrics').all()).toEqual([
      { name: 'bundle: total js', value: 5000 },
    ]);
  } finally {
    db.close();
  }
});

it('measures mismatched environments and contracts and reports busy regressions', async () => {
  const { stdout, outcome } = await runFixture(
    ['bench', '--only', 'bundle', '--compare', '--record'],
    { busy: true },
  );

  expect(outcome.status).toBe('regressed');
  expect(stdout).toContain('REGRESSED');
  expect(stdout).toContain('different CPU');
  expect(stdout).toContain('different Bun');
  expect(stdout).toContain('contract');
  expect(stdout).toContain('busy');
});

for (const options of [{ fail: true }, { invalid: true }]) {
  it(`retains partial measurements and comparison fields after ${options.fail ? 'failure' : 'invalid measurements'}`, async () => {
    const { directory, history, outcome } = await runFixture(
      ['bench', '--only', 'bundle,visor', '--compare', '--record'],
      options,
    );

    expect(outcome.status).toBe('failed');
    expect(await readdir(join(directory, 'perf/results'))).toHaveLength(1);

    const db = new Database(history, { readonly: true });

    try {
      expect(db.query('SELECT status FROM runs').get()).toEqual({ status: 'failed' });
      expect(db.query('SELECT name, value, baseline, regressed FROM metrics').all()).toEqual([
        { name: 'bundle: total js', value: 5000, baseline: 100, regressed: 1 },
      ]);
    } finally {
      db.close();
    }
  });
}

it('uses the default nightly baseline and prints busy regressions with the full report path', async () => {
  const { stdout, history } = await runFixture(['nightly'], { busy: true });

  expect(stdout).toContain('1 regressed metric');
  expect(stdout).toContain('busy');

  const path = stdout.trim().split('Full report: ')[1];

  expect(path).toBeDefined();
  expect(path.startsWith(join(history, '..'))).toBe(true);

  const report = await Bun.file(path).text();

  expect(report).toContain('demo startup line 0');
  expect(report).toContain('demo startup line 99');
});

const runCli = async (directory: string, args: string[]) => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--preload',
      './src/build/bench/cli.fixture.ts',
      'src/build/bench/cli.ts',
      ...args,
    ],
    {
      cwd: APP,
      env: { ...process.env, BENCH_FIXTURE: JSON.stringify({ root: directory }) },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { stdout, stderr, code };
};

it('writes a baseline from dirty and busy runs without an override', async () => {
  const { directory } = await runFixture(['bench'], { changed: true, busy: true });
  const baseline = join(directory, 'new-baseline.json');

  const { stdout, stderr, code } = await runCli(directory, [
    'baseline',
    '--runs',
    '1',
    '--baseline',
    baseline,
  ]);

  expect(code).toBe(0);
  expect(stderr).toBe('');
  expect(stdout).toContain('Warning:');
  expect(stdout).toContain('dirty=true');
  expect(stdout).toContain('load=100000');
  expect((await Bun.file(baseline).json()).dirty).toBe(true);
});

it('writes the default baseline from full runs after a focused one', async () => {
  const { directory } = await runFixture(['bench']);
  const baseline = join(directory, 'new-baseline.json');

  for (const args of [[], [], ['--only', 'bundle']])
    expect((await runCli(directory, args)).code).toBe(0);

  const { stderr, code } = await runCli(directory, ['baseline', '--baseline', baseline]);

  expect(stderr).toBe('');
  expect(code).toBe(0);
  expect(await Bun.file(baseline).json()).toMatchObject({
    runs: 3,
    metrics: [
      { name: 'bundle: total js' },
      { name: 'visor: startup' },
      { name: 'server: demo rss after seeding' },
      { name: 'stream: demo rss after streaming' },
    ],
  });
});

it('retains regression exit codes and recognizes --no-fail without parsed state', async () => {
  const { directory } = await runFixture(['bench', '--only', 'bundle']);

  for (const noFail of [false, true]) {
    const { stdout, stderr, code } = await runCli(directory, [
      '--only',
      'bundle',
      '--compare',
      ...(noFail ? ['--no-fail'] : []),
    ]);

    expect(code).toBe(noFail ? 0 : 1);
    expect(stdout).toContain('REGRESSED');
    expect(stderr).not.toContain('Incompatible');
  }
});
