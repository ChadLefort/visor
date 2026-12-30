import { Database } from 'bun:sqlite';
import { expect, it } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { ResultSchema } from './metrics';

const APP = fileURLToPath(new URL('../../..', import.meta.url));
const PHONE = '00008150-000000000000001E';
const temporary = temporaryDirectories('bench-cli-');

it('reports an empty SQLite history through the package command', async () => {
  const directory = await temporary();
  const history = join(directory, 'history.sqlite');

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
  options: {
    fail?: boolean;
    invalid?: boolean;
    busy?: boolean;
    changed?: boolean;
    heats?: boolean;
  } = {},
) => {
  const directory = await temporary();
  const history = join(directory, 'history.sqlite');

  const original = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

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

const readHistory = <T>(path: string, read: (db: Database) => T) => {
  const db = new Database(path, { readonly: true });

  try {
    return read(db);
  } finally {
    db.close();
  }
};

it('saves and records focused runs even when source changes', async () => {
  const { directory, history, outcome } = await runFixture(
    ['bench', '--only', 'bundle', '--record'],
    { changed: true },
  );

  expect(outcome.status).toBe('ok');
  expect(outcome.result.dirty).toBe(true);
  expect(await readdir(join(directory, 'perf/results'))).toHaveLength(1);

  readHistory(history, (db) => {
    expect(db.query('SELECT status, dirty FROM runs').get()).toEqual({ status: 'ok', dirty: 1 });
    expect(db.query('SELECT name, value FROM metrics').all()).toEqual([
      { name: 'bundle: total js', value: 5000 },
    ]);
  });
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

    readHistory(history, (db) => {
      expect(db.query('SELECT status FROM runs').get()).toEqual({ status: 'failed' });
      expect(db.query('SELECT name, value, baseline, regressed FROM metrics').all()).toEqual([
        { name: 'bundle: total js', value: 5000, baseline: 100, regressed: 1 },
      ]);
    });
  });
}

it("doesn't say a failed run had no regressions", async () => {
  const { stdout, outcome } = await runFixture(['bench', '--only', 'visor', '--compare'], {
    fail: true,
  });

  expect(outcome.status).toBe('failed');
  expect(stdout).not.toContain('No regressions');
});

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

  for (const args of [[], [], ['--only', 'bundle']]) {
    expect((await runCli(directory, args)).code).toBe(0);
  }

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

it.each([
  {
    group: 'ios',
    machine: { platform: 'iphonesimulator', os: 'iOS 27.2 on iPhone 17 simulator' },
    metric: { name: 'ios: cold launch', value: 400 },
  },
  {
    group: 'mac',
    machine: { platform: 'macosx', os: 'macOS 27.2 in a 2560x1410 window at 144.0 Hz' },
    metric: { name: 'mac: cold launch', value: 900 },
  },
  {
    group: 'lighthouse',
    machine: {},
    metric: { name: 'lighthouse: / desktop accessibility', value: 0.9 },
  },
])(
  'keeps $group runs out of full runs and their baselines, and in a baseline of their own',
  async ({ group, machine, metric }) => {
    const { directory, history, outcome } = await runFixture([
      'bench',
      '--only',
      group,
      '--record',
    ]);

    expect(outcome.result.machine).toMatchObject(machine);
    expect(readHistory(history, (db) => db.query('SELECT platform FROM runs').get())).toEqual({
      platform: outcome.result.machine.platform,
    });

    const web = await runCli(directory, ['baseline', '--runs', '1']);

    expect(web.code).toBe(2);
    expect(web.stderr).toContain('No full runs yet');
    expect((await runCli(directory, ['baseline', '--only', group, '--runs', '1'])).code).toBe(0);
    expect(await Bun.file(join(directory, `perf/baseline-${group}.json`)).json()).toMatchObject({
      machine,
      metrics: [metric],
    });

    const compared = await runCli(directory, ['--only', group, '--compare']);

    expect(compared.code).toBe(0);
    expect(compared.stdout).toContain(`baseline-${group}`);
    expect(compared.stdout).not.toContain('Warning: platform');
  },
);

it.each([
  ['ios', ['--device', PHONE]],
  ['mac', []],
])("doesn't take a run of the %s group for the iPhone's", async (group, device) => {
  const { directory, outcome } = await runFixture(['bench', '--only', group]);
  const phone = await runCli(directory, ['baseline', '--only', 'ios', ...device, '--runs', '1']);

  expect(outcome.result.focused).toBeUndefined();
  expect(phone.code).toBe(2);
  expect(phone.stderr).toContain('No iPhone runs yet');
});

it("refuses an app's run on a busy machine, before building or measuring", async () => {
  for (const app of ['mac', 'ios']) {
    const { directory, history, outcome } = await runFixture(['bench', '--only', app, '--record'], {
      busy: true,
    });

    expect(outcome.status).toBe('refused');
    expect(outcome.reason).toContain('the load is 100000.0');
    expect(await Bun.file(join(directory, 'built')).exists()).toBe(false);

    readHistory(history, (db) =>
      expect(db.query('SELECT platform, status FROM runs').get()).toEqual({
        platform: app === 'mac' ? 'macosx' : 'iphonesimulator',
        status: 'refused',
      }),
    );
  }
});

it('warns about a run the machine throttled through, and leaves it out of a baseline', async () => {
  const { directory, outcome } = await runFixture(['bench', '--only', 'mac'], { heats: true });

  expect(outcome.status).toBe('ok');
  expect(outcome.warnings).toContain('The machine throttled for heat during the run.');

  const baseline = await runCli(directory, ['baseline', '--only', 'mac', '--runs', '1']);

  expect(baseline.code).toBe(2);
  expect(baseline.stdout).toContain('throttling for heat');
  expect(baseline.stderr).toContain('not counting those left out');
});

it('keeps a phone in a baseline apart from the simulator and compares with it', async () => {
  const phone = ['--only', 'ios', '--device', PHONE];
  const { directory, outcome } = await runFixture(['bench', ...phone]);

  expect(outcome.result.machine.platform).toBe('iphoneos');

  const baseline = await runCli(directory, ['baseline', ...phone, '--runs', '1']);

  expect(baseline.code).toBe(0);
  expect(await Bun.file(join(directory, 'perf/baseline-ios-device.json')).json()).toMatchObject({
    machine: { platform: 'iphoneos' },
  });

  const compared = await runCli(directory, [...phone, '--compare']);

  expect(compared.code).toBe(0);
  expect(compared.stdout).toContain('baseline-ios-device');
  expect(compared.stdout).toContain('No regressions past tolerance.');
});

it('runs the iPhone, Mac and Lighthouse groups only on their own, and a device only for the phone', async () => {
  const directory = await temporary();

  for (const [args, message] of [
    [['--only', 'ios,bundle'], 'The ios group runs on its own.'],
    [['--only', 'mac,bundle'], 'The mac group runs on its own.'],
    [['--only', 'mac', '--device', PHONE], '--device needs --only ios.'],
    [['--only', 'bundle,lighthouse'], 'The lighthouse group runs on its own.'],
    [['--only', 'bundle', '--device', PHONE], '--device needs --only ios.'],
  ] as const) {
    const { stderr, code } = await runCli(directory, [...args]);

    expect(code).toBe(2);
    expect(stderr).toContain(message);
  }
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
