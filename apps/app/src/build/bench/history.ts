import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Change } from './compare';
import { formatValue, table } from './metrics';
import type { Metric, Result } from './metrics';

export const DEFAULT_HISTORY = join(homedir(), '.local/share/pi-bench/history.sqlite');

export type RunStatus = 'ok' | 'regressed' | 'refused' | 'failed';

export const metricGroup = (name: string) => {
  const prefix = name.split(':', 1)[0];

  if (prefix === 'load') return 'loads';

  if (prefix === 'interaction') return 'interactions';

  return prefix === 'endpoint' ? 'endpoints' : prefix;
};

const storedMetric = (metric: Metric) => {
  if (metric.name.startsWith('idle: ')) {
    return { value: metric.value / 1024, unit: 'KB/min', scale: 1 / 1024 };
  }

  if (['heap', 'rss', 'ios memory', 'mac memory'].includes(metric.kind)) {
    return { value: metric.value / 1024 ** 2, unit: 'MB', scale: 1 / 1024 ** 2 };
  }

  return { value: metric.value, unit: metric.unit === 'B' ? 'bytes' : metric.unit, scale: 1 };
};

export const historyValue = (value: number, unit: string) => {
  if (unit === 'bytes') return formatValue(value, 'B');

  if (unit === 'KB/min' || unit === 'MB') return `${value.toFixed(1)} ${unit}`;

  if (
    unit === 'ms' ||
    unit === 'µs' ||
    unit === '/s' ||
    unit === 'count' ||
    unit === 'score' ||
    unit === 'ms/s'
  ) {
    return formatValue(value, unit);
  }

  return String(value);
};

const insertResult = (db: Database, result: Result, status: RunStatus, changes: Change[]) => {
  const id = crypto.randomUUID();
  const earlier = new Map(changes.map((change) => [change.name, change]));

  const insertRun = db.prepare(
    'INSERT INTO runs (id, sha, run_at, platform, cpu, cores, bun, load_max, dirty, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );

  const insertMetric = db.prepare('INSERT INTO metrics VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

  db.transaction(() => {
    const { machine } = result;

    insertRun.run(
      id,
      result.sha,
      new Date(result.date).toISOString(),
      machine.platform,
      machine.cpu,
      machine.cores,
      machine.bun,
      machine.load,
      Number(result.dirty),
      status,
    );

    for (const metric of result.metrics) {
      const stored = storedMetric(metric);
      const change = earlier.get(metric.name);

      insertMetric.run(
        id,
        metric.name,
        metricGroup(metric.name),
        metric.kind,
        stored.unit,
        stored.value,
        change?.before === undefined ? null : change.before * stored.scale,
        change?.tolerancePct ?? null,
        change?.deltaPct ?? null,
        Number(change?.regressed ?? false),
      );
    }
  })();
};

export const recordResult = async (
  path: string,
  result: Result,
  status: RunStatus = 'ok',
  changes: Change[] = [],
) => {
  await mkdir(dirname(path), { recursive: true });

  const db = new Database(path);

  try {
    db.run(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, sha TEXT NOT NULL, run_at TEXT NOT NULL, platform TEXT, cpu TEXT, cores INTEGER, bun TEXT, load_max REAL, dirty INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL CHECK (status IN ('ok','regressed','busy','refused','failed')));
      CREATE TABLE IF NOT EXISTS metrics (run_id TEXT NOT NULL REFERENCES runs(id), name TEXT NOT NULL, grp TEXT NOT NULL, kind TEXT NOT NULL, unit TEXT NOT NULL, value REAL NOT NULL, baseline REAL, tolerance_pct REAL, delta_pct REAL, regressed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (run_id, name));
      CREATE INDEX IF NOT EXISTS metrics_name ON metrics(name, run_id);
    `);

    insertResult(db, result, status, changes);
  } finally {
    db.close();
  }
};

type HistoryMetric = { name: string; value: number; unit: string };

export const MAC_APP_PLATFORM = 'macosx';

const APP_RUNS = {
  ios: "coalesce(platform, '') LIKE 'iphone%'",
  mac: `coalesce(platform, '') = '${MAC_APP_PLATFORM}'`,
} as const;

export type AppLane = keyof typeof APP_RUNS;

const WEB_RUNS = `NOT (${APP_RUNS.ios} OR ${APP_RUNS.mac})`;

const laneRuns = (app: AppLane | undefined) => (app ? APP_RUNS[app] : WEB_RUNS);

export const appLane = (platform: string): AppLane | undefined => {
  if (platform.startsWith('iphone')) return 'ios';

  return platform === MAC_APP_PLATFORM ? 'mac' : undefined;
};

const hasRuns = (db: Database) =>
  db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'runs'").get() !== null;

const readHistory = (path: string, last: number, app: AppLane | undefined) => {
  if (!existsSync(path)) return [];

  const db = new Database(path, { readonly: true });

  try {
    if (!hasRuns(db)) return [];

    const runs = db
      .query<{ id: string; sha: string; run_at: string }, [number]>(
        `SELECT id, sha, run_at FROM runs WHERE ${laneRuns(app)} ORDER BY run_at DESC, rowid DESC LIMIT ?`,
      )
      .all(last)
      .reverse();

    const metrics = db.query<HistoryMetric, [string]>(
      'SELECT name, value, unit FROM metrics WHERE run_id = ? ORDER BY rowid',
    );

    return runs.map((run) => ({ ...run, metrics: metrics.all(run.id) }));
  } finally {
    db.close();
  }
};

const BARS = '▁▂▃▄▅▆▇█';

const sparkline = (values: (number | undefined)[]) => {
  const known = values.filter((value) => value !== undefined);
  const low = Math.min(...known);
  const span = Math.max(...known) - low;

  return values
    .map((value) => {
      if (value === undefined) return ' ';

      return BARS[span ? Math.round(((value - low) / span) * (BARS.length - 1)) : 0];
    })
    .join('');
};

export const formatHistory = async (path: string, last: number, app?: AppLane) => {
  const runs = readHistory(path, last, app);
  const latest = runs.at(-1);

  if (!latest) return `No results in ${path} yet. Record one with bun run bench --record.`;

  const values = (name: string) =>
    runs.map((run) => run.metrics.find((metric) => metric.name === name)?.value);

  const first = runs[0];

  const metrics = new Map(
    runs.flatMap((run) => run.metrics.map((metric) => [metric.name, metric])),
  );

  return [
    `${runs.length} runs, ${first.run_at.slice(0, 10)} (${first.sha.slice(0, 8)}) to ${latest.run_at.slice(0, 10)} (${latest.sha.slice(0, 8)})`,
    '',
    table([
      ['metric', 'trend', 'min', 'max', 'latest'],
      ...[...metrics.values()].map(({ name, unit }) => {
        const series = values(name);
        const known = series.filter((value) => value !== undefined);
        const current = series.at(-1);

        return [
          name,
          sparkline(series),
          historyValue(Math.min(...known), unit),
          historyValue(Math.max(...known), unit),
          current === undefined ? 'missing' : historyValue(current, unit),
        ];
      }),
    ]),
  ].join('\n');
};

export const nightlyHistory = (
  path: string,
  names: string[],
  { runAt, app }: { runAt: string; app?: AppLane },
) => {
  if (!existsSync(path)) return { lastOk: undefined, trends: [] };

  const db = new Database(path, { readonly: true });

  try {
    if (!hasRuns(db)) return { lastOk: undefined, trends: [] };

    const lastOk =
      db
        .query<{ sha: string }, [string]>(
          `SELECT sha FROM runs WHERE status = 'ok' AND run_at < ? AND ${laneRuns(app)} ORDER BY run_at DESC, rowid DESC LIMIT 1`,
        )
        .get(runAt) ?? undefined;

    const points = db.query<
      { run_at: string; status: RunStatus; value: number | null; unit: string | null },
      [string, string]
    >(
      `SELECT r.run_at, r.status, m.value, m.unit FROM runs r LEFT JOIN metrics m ON m.run_id = r.id AND m.name = ? WHERE r.run_at <= ? AND ${laneRuns(app)} ORDER BY r.run_at DESC, r.rowid DESC LIMIT 7`,
    );

    return {
      lastOk,
      trends: names.map((name) => ({ name, points: points.all(name, runAt).reverse() })),
    };
  } finally {
    db.close();
  }
};
