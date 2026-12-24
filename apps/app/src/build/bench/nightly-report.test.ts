import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Outcome } from './cli';
import { compareResults } from './compare';
import { nightlyHistory, recordResult } from './history';
import { CONTRACT_VERSION, measured, ResultSchema } from './metrics';
import type { Result } from './metrics';
import { formatNightly, formatWarning } from './nightly-report';

const directories: string[] = [];

// The commit dates are fixed and the preload gives Git no config, so the history is the test's own.
const git = (cwd: string, ...args: string[]) => {
  const run = Bun.spawnSync(['git', ...args], {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.com',
      GIT_AUTHOR_DATE: '2026-11-01T00:00:00Z',
      GIT_COMMITTER_NAME: 'Fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.com',
      GIT_COMMITTER_DATE: '2026-11-01T00:00:00Z',
    },
  });

  if (run.exitCode !== 0) throw new Error(run.stderr.toString());

  return run.stdout.toString().trim();
};

const fixture = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bench-nightly-'));

  const original = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

  const baseline: Result = {
    ...original,
    contractVersion: CONTRACT_VERSION,
    metrics: [measured('render', 'render: /chat html', 10)],
  };

  const result: Result = {
    ...baseline,
    date: '2026-11-08T00:00:00.000Z',
    metrics: [measured('render', 'render: /chat html', 20)],
  };

  const outcome: Outcome = {
    result,
    status: 'regressed',
    warnings: [],
    demoLog: ['earliest startup log', 'latest startup log'],
    changes: compareResults(baseline, result),
  };

  directories.push(directory);

  return { directory, baseline, outcome, history: join(directory, 'history.sqlite') };
};

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

it('keeps ok runs completely silent', async () => {
  const { outcome, history, directory } = await fixture();

  expect(
    await formatNightly({ ...outcome, status: 'ok' }, history, 'baseline.json', directory),
  ).toBe('');
  expect(await Bun.file(history).exists()).toBe(false);
});

it('reports regressions with no history and maps render to the server command', async () => {
  const { outcome, history, directory } = await fixture();
  const report = await formatNightly(outcome, history, 'baseline.json', directory);

  expect(report).toContain('10.0 ms → 20.0 ms');
  expect(report).toContain('100.0');
  expect(report).toContain('20.0');
  expect(report).toContain('No recorded nights yet');
  expect(report).toContain('No earlier ok run');
  expect(report).toContain("bun run bench --only server --compare --baseline 'baseline.json'");
  expect(report).toContain('docs/internal/bench.md');
  expect(report.length).toBeLessThan(6000);
  expect(await Bun.file(history).exists()).toBe(false);
});

it('reports regressions against a SQLite file without tables', async () => {
  const { outcome, history, directory } = await fixture();

  new Database(history).close();

  expect(await formatNightly(outcome, history, 'baseline.json', directory)).toContain(
    'No earlier ok run',
  );
});

it('mentions gone optional chunks in one line alongside regressions', async () => {
  const { outcome, baseline, history, directory } = await fixture();

  baseline.metrics.push(
    { ...measured('bundle', 'bundle: chunk smaller', 5000), optional: true },
    { ...measured('bundle', 'bundle: chunk removed', 4000), optional: true },
  );

  outcome.changes = compareResults(baseline, outcome.result);

  const report = await formatNightly(outcome, history, 'baseline.json', directory);

  expect(report).toContain('Bench nightly: 1 regressed metric(s)');
  expect(report.split('\n').filter((line) => line.includes('bundle: chunk'))).toEqual([
    'Gone optional metrics: bundle: chunk smaller, bundle: chunk removed',
  ]);
});

it('shows seven recent runs and commits since the last ok run', async () => {
  const { outcome, history, directory } = await fixture();
  const repository = join(directory, 'repository');
  const subjects = ['Tidy the chat list', 'Render the sidebar later', 'Cache the dashboard'];

  git(directory, 'init', '-q', '-b', 'main', repository);
  git(repository, 'commit', '-q', '--allow-empty', '-m', 'Last ok night');

  const sha = git(repository, 'rev-parse', 'HEAD');

  for (const subject of subjects) git(repository, 'commit', '-q', '--allow-empty', '-m', subject);

  for (let day = 1; day <= 8; day += 1) {
    await recordResult(
      history,
      {
        ...outcome.result,
        sha,
        date: `2026-11-0${day}T00:00:00.000Z`,
        metrics: [measured('render', 'render: /chat html', day)],
      },
      day === 1 ? 'ok' : 'regressed',
    );
  }

  const historyData = nightlyHistory(history, ['render: /chat html'], {
    runAt: outcome.result.date,
  });

  const report = await formatNightly(outcome, history, 'baseline.json', repository);

  expect(historyData.trends[0].points.map(({ value }) => value)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  expect(report).toContain(`Commits since ${sha.slice(0, 12)}`);
  expect(report).toContain('2026-11-02');
  expect(report).not.toContain('2026-11-01');
  expect(report.length).toBeLessThan(6000);

  const full = await Bun.file(report.split('Full report: ')[1]).text();
  const range = full.split(`Commits since ${sha.slice(0, 12)}:\n`)[1]?.split('\n\n')[0] ?? '';

  expect(range.split('\n').map((line) => /^[0-9a-f]{7,} (.+)$/.exec(line)?.[1])).toEqual(
    subjects.toReversed(),
  );
});

it("reads a Mac lane's nights and last ok run from the Mac app's runs, not the web's", async () => {
  const { baseline, outcome, history, directory } = await fixture();
  const machine = { ...outcome.result.machine, platform: 'macosx' };
  const launch = (value: number) => [measured('mac timing', 'mac: cold launch', value)];
  const night = (sha: string, day: number) => ({ sha, date: `2026-11-0${day}T00:00:00.000Z` });

  await recordResult(history, {
    ...outcome.result,
    ...night('a'.repeat(40), 1),
    machine,
    metrics: launch(900),
  });
  await recordResult(history, { ...outcome.result, ...night('b'.repeat(40), 2) });

  const result = {
    ...outcome.result,
    ...night('c'.repeat(40), 3),
    machine,
    metrics: launch(2000),
  };

  const changes = compareResults({ ...baseline, machine, metrics: launch(900) }, result);

  await recordResult(history, result, 'regressed', changes);

  const report = await formatNightly(
    { ...outcome, result, changes },
    history,
    'baseline-mac.json',
    directory,
  );

  expect(report).toContain('2026-11-01 (ok), 2026-11-03 (regressed)');
  expect(report).toContain('mac: cold launch: 900.0 ms, 2000.0 ms');
  expect(report).toContain(`Commits since ${'a'.repeat(12)}`);
});

it('bounds large reports and multiline warnings', async () => {
  const { outcome, history, directory } = await fixture();

  const changes = Array.from({ length: 200 }, (_, index) => ({
    ...outcome.changes[0],
    name: `render: page ${index}`,
  }));

  const report = await formatNightly({ ...outcome, changes }, history, 'baseline.json', directory);

  expect(report.length).toBeLessThan(6000);
  expect(report).toContain('[truncated]');

  const path = report.split('Full report: ')[1];
  const full = await Bun.file(path).text();

  expect(full).toContain('render: page 199');
  expect(full).toContain('earliest startup log');
  expect(full).toContain('latest startup log');
  expect(full).toContain('Reproduce:');
  expect(full).toContain('commit range');
  expect(full).toContain('docs/internal/bench.md');

  const warning = formatWarning('failed', 'failure\n'.repeat(2000));

  expect(warning.split('\n')).toHaveLength(4);
  expect(warning.length).toBeLessThan(6000);
});

it('keeps regression evidence alongside busy warnings and measurement failures', async () => {
  const { outcome, history, directory } = await fixture();

  const report = await formatNightly(
    { ...outcome, status: 'failed', reason: 'specific failure', warnings: ['Machine was busy.'] },
    history,
    'baseline.json',
    directory,
  );

  expect(report).toContain('Machine was busy');
  expect(report).toContain('specific failure');
  expect(report).toContain('render: /chat html');
});
