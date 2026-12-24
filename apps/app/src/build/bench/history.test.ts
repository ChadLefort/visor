import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { compareResults } from './compare';
import { formatHistory, nightlyHistory, recordResult } from './history';
import { CONTRACT_VERSION, measured, ResultSchema } from './metrics';

const directories: string[] = [];

const historyPath = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bench-history-'));

  directories.push(directory);

  return join(directory, 'history.sqlite');
};

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

it('reports an empty history without creating a file', async () => {
  const path = await historyPath();

  expect(await formatHistory(path, 10)).toContain('No results');
  expect(await Bun.file(path).exists()).toBe(false);
});

it('records repeated runs and reports the newest values', async () => {
  const path = await historyPath();

  const result = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

  const metric = { ...result.metrics[0], value: 100 };

  await recordResult(path, { ...result, metrics: [metric] });
  await recordResult(path, { ...result, metrics: [{ ...metric, value: 200 }] });

  expect(await formatHistory(path, 10)).toContain('2 runs');
  expect(await formatHistory(path, 1)).toContain('1 runs');
  expect(await formatHistory(path, 1)).toContain(metric.name);
});

for (const refused of [false, true]) {
  it(`keeps historical rows when the latest run is ${refused ? 'refused' : 'partial'}`, async () => {
    const path = await historyPath();

    const result = ResultSchema.parse(
      await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
    );

    await recordResult(path, {
      ...result,
      metrics: [measured('server', 'server: outside selection', 99)],
    });
    await recordResult(path, {
      ...result,
      metrics: [measured('bundle', 'bundle: total js', 2048)],
    });
    await recordResult(
      path,
      { ...result, metrics: refused ? [] : [measured('render', 'render: /chat html', 3)] },
      refused ? 'refused' : 'failed',
    );

    const report = await formatHistory(path, 2);
    const rows = report.split('\n');

    expect(report).toContain('2 runs');
    expect(rows.find((line) => line.startsWith('bundle: total js'))).toMatch(
      /▁\s+2\.0 KB\s+2\.0 KB\s+missing$/,
    );
    expect(report).not.toContain('server: outside selection');
    expect(await formatHistory(path, 3)).toContain('server: outside selection');

    if (!refused) {
      expect(rows.find((line) => line.startsWith('render: /chat html'))).toMatch(
        /▁\s+3\.00 ms\s+3\.00 ms\s+3\.00 ms$/,
      );
    }

    expect(await formatHistory(path, 1)).not.toContain('bundle: total js');
  });
}

it('stores Grafana units and comparison fields in a WAL database', async () => {
  const path = await historyPath();

  const fixture = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

  const result = {
    ...fixture,
    contractVersion: CONTRACT_VERSION,
    metrics: [
      measured('bundle', 'bundle: total js', 2048),
      measured('heap', 'load: /chat js heap', 2 * 1024 ** 2),
      measured('stream bytes', 'idle: dashboard bytes/min', 2048),
      measured('render', 'render: /chat html', 3),
      measured('rss', 'stream: demo rss after streaming', 400 * 1024 ** 2),
    ],
  };

  const baseline = {
    ...result,
    metrics: result.metrics.map((metric) => ({ ...metric, value: metric.value / 2 })),
  };

  await recordResult(path, result, 'regressed', compareResults(baseline, result));

  const db = new Database(path, { readonly: true });

  try {
    expect(db.query('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    expect(db.query('SELECT status, run_at, dirty FROM runs').get()).toEqual({
      status: 'regressed',
      run_at: result.date,
      dirty: 0,
    });
    expect(
      db
        .query(
          'SELECT grp, unit, value, baseline, delta_pct, tolerance_pct, regressed FROM metrics ORDER BY rowid',
        )
        .all(),
    ).toEqual([
      {
        grp: 'bundle',
        unit: 'bytes',
        value: 2048,
        baseline: 1024,
        delta_pct: 100,
        tolerance_pct: 100,
        regressed: 0,
      },
      {
        grp: 'loads',
        unit: 'MB',
        value: 2,
        baseline: 1,
        delta_pct: 100,
        tolerance_pct: 100,
        regressed: 0,
      },
      {
        grp: 'idle',
        unit: 'KB/min',
        value: 2,
        baseline: 1,
        delta_pct: 100,
        tolerance_pct: 50,
        regressed: 1,
      },
      {
        grp: 'render',
        unit: 'ms',
        value: 3,
        baseline: 1.5,
        delta_pct: 100,
        tolerance_pct: (2 / 1.5) * 100,
        regressed: 0,
      },
      {
        grp: 'stream',
        unit: 'MB',
        value: 400,
        baseline: 200,
        delta_pct: 100,
        tolerance_pct: 10,
        regressed: 1,
      },
    ]);
  } finally {
    db.close();
  }
});

it("keeps the apps' runs out of the web's trends and nightly's last good run", async () => {
  const path = await historyPath();

  const result = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

  await recordResult(path, {
    ...result,
    sha: 'web',
    date: '2026-11-28T10:00:00.000Z',
    metrics: [measured('bundle', 'bundle: total js', 1024)],
  });
  await recordResult(path, {
    ...result,
    sha: 'iphone',
    date: '2026-11-28T11:00:00.000Z',
    machine: { ...result.machine, platform: 'iphonesimulator' },
    metrics: [measured('ios timing', 'ios: cold launch', 400)],
  });
  await recordResult(path, {
    ...result,
    sha: 'mac',
    date: '2026-11-28T11:30:00.000Z',
    machine: { ...result.machine, platform: 'macosx' },
    metrics: [measured('mac timing', 'mac: cold launch', 900)],
  });

  const web = await formatHistory(path, 10);
  const iphone = await formatHistory(path, 10, 'ios');
  const mac = await formatHistory(path, 10, 'mac');

  expect(web).toContain('1 runs');
  expect(web).toContain('bundle: total js');
  expect(web).not.toContain('ios: cold launch');
  expect(iphone).toContain('ios: cold launch');
  expect(iphone).not.toContain('bundle: total js');
  expect(web).not.toContain('mac: cold launch');
  expect(iphone).not.toContain('mac: cold launch');
  expect(mac).toContain('1 runs');
  expect(mac).toContain('mac: cold launch');

  const runAt = '2026-11-28T12:00:00.000Z';
  const nightly = nightlyHistory(path, ['bundle: total js'], { runAt });

  expect(nightly.lastOk).toEqual({ sha: 'web' });
  expect(nightly.trends[0].points).toHaveLength(1);
});

it('rolls back the whole run if a metric cannot be inserted', async () => {
  const path = await historyPath();

  const fixture = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

  const metric = measured('bundle', 'bundle: total js', 1);

  await expect(recordResult(path, { ...fixture, metrics: [metric, metric] })).rejects.toThrow();

  const db = new Database(path, { readonly: true });

  try {
    expect(db.query('SELECT count(*) AS n FROM runs').get()).toEqual({ n: 0 });
    expect(db.query('SELECT count(*) AS n FROM metrics').get()).toEqual({ n: 0 });
    expect(await formatHistory(path, 7)).toContain('No results');
  } finally {
    db.close();
  }
});

it('reports a new empty SQLite database without creating tables', async () => {
  const path = await historyPath();

  new Database(path).close();

  expect(await formatHistory(path, 10)).toContain('No results');

  const db = new Database(path, { readonly: true });

  try {
    expect(db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all()).toEqual([]);
  } finally {
    db.close();
  }
});
