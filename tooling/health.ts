import * as z from 'zod/mini';

import { fallow, HEALTH_SCORE, NEAR_FLOOR } from './check-output';

/** The lowest health score `bun run health` passes. */
const FLOOR = 92;

const ScoreSchema = z.object({ health_score: z.object({ score: z.number() }) });

const LimitsSchema = z.object({
  max_cyclomatic: z.number(),
  max_cognitive: z.number(),
  max_crap: z.number(),
});

const ReportSchema = z.object({
  findings: z.array(
    z.object({
      path: z.string(),
      line: z.number(),
      name: z.string(),
      exceeded: z.string(),
      cyclomatic: z.number(),
      cognitive: z.number(),
      crap: z.optional(z.number()),
      // Set only for a function with an override in .fallowrc.jsonc.
      effective_thresholds: z.optional(LimitsSchema),
    }),
  ),
  summary: z.object({
    max_cyclomatic_threshold: z.number(),
    max_cognitive_threshold: z.number(),
    max_crap_threshold: z.number(),
  }),
});

type Report = z.infer<typeof ReportSchema>;

type Metric = 'cyclomatic' | 'cognitive' | 'crap';

const METRICS: Record<Metric, string> = {
  cyclomatic: 'cyclomatic',
  cognitive: 'cognitive',
  crap: 'CRAP',
};

const isMetric = (name: string): name is Metric => Object.hasOwn(METRICS, name);

// Fallow names what broke as `cyclomatic`, `cognitive_crap`, `both`, `all` and the like. One it
// names some other way shows every metric rather than none.
const brokenMetrics = (exceeded: string): Metric[] => {
  if (exceeded === 'both') return ['cyclomatic', 'cognitive'];

  const named = exceeded.split('_').filter(isMetric);

  return exceeded === 'all' || named.length === 0 ? ['cyclomatic', 'cognitive', 'crap'] : named;
};

/** One function over its limits, as `path:line name: metric value, limit n`. */
const describeFinding = (finding: Report['findings'][number], defaults: Report['summary']) => {
  const limits = finding.effective_thresholds ?? {
    max_cyclomatic: defaults.max_cyclomatic_threshold,
    max_cognitive: defaults.max_cognitive_threshold,
    max_crap: defaults.max_crap_threshold,
  };

  const broken = brokenMetrics(finding.exceeded).map(
    (metric) =>
      `${METRICS[metric]} ${finding[metric] ?? 'unknown'}, limit ${limits[`max_${metric}`]}`,
  );

  return `${finding.path}:${finding.line} ${finding.name}: ${broken.join('; ')}`;
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

// Fallow's JSON is the only form that names each function's limit, and it runs to megabytes, so it
// never reaches the terminal: a report it can't read says so instead.
const reportFindings = (stdout: string, exitCode: number) => {
  const json = parseJson(stdout);
  const report = ReportSchema.safeParse(json);

  if (json === undefined) console.error(stdout.trim());

  if (!report.success || report.data.findings.length === 0) {
    console.error(
      `fallow health failed (exit code ${exitCode}) without a finding this script reads. Run fallow health for its own report.`,
    );

    return;
  }

  const { findings, summary } = report.data;

  console.error(
    `${findings.length} ${findings.length === 1 ? 'function is' : 'functions are'} over the complexity limits in .fallowrc.jsonc:`,
  );

  for (const finding of findings) console.error(`  ${describeFinding(finding, summary)}`);
};

/**
 * Fallow's complexity check, with `args` added, listing each function over its limits when it
 * fails. Its exit code.
 */
export const checkComplexity = (args: string[] = []) => {
  const complexity = fallow(['health', '--format', 'json', '--quiet', '--explain', ...args]);

  if (complexity.exitCode !== 0) reportFindings(complexity.stdout, complexity.exitCode);

  return complexity.exitCode;
};

const checkScore = () => {
  const scored = fallow([
    'health',
    '--score',
    '--min-score',
    String(FLOOR),
    '--format',
    'json',
    '--quiet',
  ]);

  const score = ScoreSchema.safeParse(parseJson(scored.stdout));

  if (!score.success) {
    console.error('Fallow gave no health score.');
    process.exit(scored.exitCode || 1);
  }

  const { score: value } = score.data.health_score;
  const margin = Math.round((value - FLOOR) * 10) / 10;

  // A score that sits just above its floor fails on the next small change, so it says so first.
  if (margin < 0) console.error(`${HEALTH_SCORE}${value} is under the floor of ${FLOOR}.`);
  else if (margin < 1) console.log(`${HEALTH_SCORE}${value}, ${margin} ${NEAR_FLOOR} of ${FLOOR}.`);
  else console.log(`${HEALTH_SCORE}${value}, floor ${FLOOR}.`);

  return scored.exitCode;
};

if (import.meta.main) {
  const complexity = checkComplexity();
  const scored = checkScore();

  process.exit(complexity || scored);
}
