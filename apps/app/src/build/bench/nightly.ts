import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { root } from './build';
import { BASELINE, runBench } from './cli';
import type { Outcome } from './cli';
import type { Change } from './compare';
import { DEFAULT_HISTORY, historyValue, metricGroup, nightlyHistory } from './history';
import { formatValue, table } from './metrics';
import { withSignalCleanup } from './process';

const compact = (value: string, limit: number) => {
  if (value.length <= limit) return value;

  return `${value.slice(0, limit - 16)}\n[truncated]`;
};

const oneLine = (value: string) => value.replaceAll(/\s+/g, ' ').trim();

export const formatWarning = (status: string, reason: string) =>
  [
    `Bench nightly: ${status}`,
    oneLine(compact(oneLine(reason), 4800)),
    'Fix the error and rerun; check Chrome and the bench build prerequisites.',
    'See docs/internal/bench.md.',
  ].join('\n');

const commitRange = (repository: string, sha: string | undefined) => {
  if (!sha) return 'No earlier ok run in history; no commit range available.';

  const child = Bun.spawnSync(
    ['git', 'log', '--oneline', '--end-of-options', `${sha}..HEAD`, '--'],
    { cwd: repository, env: process.env, stderr: 'ignore' },
  );

  return `Commits since ${sha.slice(0, 12)}:\n${child.exitCode === 0 ? child.stdout.toString().trim() || '(none)' : 'Cannot read range; fetch the last ok commit and retry.'}`;
};

const regressionTable = (regressed: Change[]) =>
  table([
    ['metric', 'baseline → value', 'delta %', 'tolerance %'],
    ...regressed.map((change) => [
      change.name,
      `${change.before === undefined ? '?' : formatValue(change.before, change.unit)} → ${change.after === undefined ? 'gone' : formatValue(change.after, change.unit)}`,
      change.deltaPct === undefined ? 'n/a' : change.deltaPct.toFixed(1),
      change.tolerancePct === undefined ? 'n/a' : change.tolerancePct.toFixed(1),
    ]),
  ]);

const historyLines = (trends: ReturnType<typeof nightlyHistory>['trends']) => {
  const series = trends
    .map(
      ({ name, points }) =>
        `${name}: ${points.length ? points.map((point) => (point.value === null ? 'missing' : historyValue(point.value, point.unit ?? ''))).join(', ') : 'no history'}`,
    )
    .join('\n');

  const nights = trends[0]?.points
    .map((point) => `${point.run_at.slice(0, 10)} (${point.status})`)
    .join(', ');

  return { series, nights };
};

export const formatNightly = async (
  outcome: Outcome,
  history: string,
  baseline: string,
  repository: string,
) => {
  const regressed = outcome.changes.filter((change) => change.regressed);
  const gone = outcome.changes.filter((change) => change.after === undefined && !change.regressed);

  const { lastOk, trends } = nightlyHistory(
    history,
    regressed.map(({ name }) => name),
    outcome.result.date,
  );

  const { series, nights } = historyLines(trends);

  const groups = [
    ...new Set(
      regressed.map(({ name }) => {
        const group = metricGroup(name);

        return group === 'render' ? 'server' : group;
      }),
    ),
  ].join(',');

  const quotedBaseline = `'${baseline.replaceAll("'", String.raw`'\''`)}'`;

  const report = [
    `Bench nightly: ${regressed.length ? `${regressed.length} regressed metric(s)` : outcome.status} at ${outcome.result.sha.slice(0, 12)}`,
    ...(outcome.reason ? [outcome.reason] : []),
    ...outcome.warnings.map((warning) => `Warning: ${warning}`),
    ...(regressed.length ? [regressionTable(regressed)] : []),
    ...(gone.length ? [`Gone optional metrics: ${gone.map(({ name }) => name).join(', ')}`] : []),
    ...outcome.changes
      .filter((change) => change.notComparable)
      .map(({ name }) => `Not comparable: ${name}`),
    `Last 7 recorded runs, oldest first (includes this run): ${nights || 'none'}`,
    series || 'No recorded nights yet.',
    commitRange(repository, lastOk?.sha),
    `Reproduce: bun run bench --only ${groups || 'bundle'} --compare --baseline ${quotedBaseline}`,
    'Metric meanings: docs/internal/bench.md',
  ].join('\n\n');

  const path = join(
    dirname(history),
    `nightly-${outcome.result.date.replaceAll(/[:.]/g, '-')}.txt`,
  );

  await mkdir(dirname(history), { recursive: true });
  await Bun.write(path, `${report}\n\nDemo startup log:\n${outcome.demoLog.join('\n')}\n`);

  if (outcome.status === 'ok' && !outcome.warnings.length) return '';

  const footer = `\n\nFull report: ${path}`;

  return compact(report, 5999 - footer.length) + footer;
};

export const runNightly = async (args: string[]) => {
  let baseline = BASELINE;
  let history = DEFAULT_HISTORY;

  for (let index = 0; index < args.length; index += 2) {
    const value = args[index + 1];

    if (!value || value.startsWith('--')) throw new Error(`${args[index]} needs a file.`);

    if (args[index] === '--baseline') baseline = resolve(value);
    else if (args[index] === '--history') history = resolve(value);
    else throw new Error(`Unknown nightly option ${args[index]}.`);
  }

  const outcome = await runBench(
    ['--compare', '--baseline', baseline, '--record', '--history', history],
    true,
  );

  return formatNightly(outcome, history, baseline, root);
};

if (import.meta.main) {
  await withSignalCleanup(async () => {
    try {
      const report = await runNightly(process.argv.slice(2));

      if (report) console.log(report);
    } catch (error) {
      console.log(formatWarning('failed', error instanceof Error ? error.message : String(error)));
    }
  });
}
