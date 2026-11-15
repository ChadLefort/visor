import { resolve } from 'node:path';

import { readable } from './check-output';

const REPO = resolve(import.meta.dir, '..');

/**
 * The stages of `bun run check`, in order, each a package script a person can run on its own. CI's
 * check job runs each as a step of its own, and tooling/checks-workflow.test.ts holds it to this.
 */
export const STAGES = [
  { script: 'check:types', name: 'types' },
  { script: 'check:format', name: 'formatting' },
  { script: 'check:generated', name: 'generated files' },
  { script: 'lint', name: 'lint' },
  { script: 'fallow:gate', name: 'health and dead code' },
  { script: 'check:compiler', name: 'React Compiler' },
  { script: 'check:budgets', name: 'size budgets' },
  { script: 'check:docs', name: 'docs commands' },
] as const;

type Stage = (typeof STAGES)[number];

export type Result = { stage: Stage; passed: boolean; output: string; seconds: number };

// What a passing stage still says: a part it skipped on this machine, and the health score.
const NOTE = /skipped:|^Health score /;

const WIDTH = Math.max(...STAGES.map(({ name }) => name.length));

const style = (code: number) => (text: string) => `\u001B[${code}m${text}\u001B[0m`;
const plain = (text: string) => text;

const seconds = (value: number) => `${value.toFixed(1)}s`;

/** The stage's line, its output and how to run it again when it failed. */
export const report = (result: Result, colour: boolean) => {
  const [green, red, dim] = colour ? [style(32), style(31), style(2)] : [plain, plain, plain];
  const mark = result.passed ? green('✓') : red('✗');
  const lines = result.output.split('\n');
  const notes = result.passed ? lines.filter((line) => NOTE.test(line)) : [];

  const headline = [
    `${mark} ${result.stage.name.padEnd(WIDTH)}`,
    ...notes.map((note) => note.replace(/\.$/, '')),
    dim(seconds(result.seconds)),
  ].join('  ');

  if (result.passed) return headline;

  const output = result.output ? lines.map((text) => (text ? `  ${text}` : '')) : [];

  return [headline, ...output, `  Run it again: bun run ${result.stage.script}`].join('\n');
};

/** The last line: every stage that failed, or that all passed, and the time it all took. */
export const summary = (results: Result[], total: number) => {
  const failed = results.filter(({ passed }) => !passed).map(({ stage }) => stage.name);

  if (failed.length === 0) return `All ${results.length} checks passed in ${seconds(total)}.`;

  return `${failed.length} of ${results.length} checks failed in ${seconds(total)}: ${failed.join(', ')}.`;
};

// Stdout and stderr share one pipe so their lines keep the order the stage wrote them in.
const run = async (stage: Stage): Promise<Result> => {
  const started = performance.now();

  const child = Bun.spawn(['sh', '-c', 'exec "$0" run "$1" 2>&1', process.execPath, stage.script], {
    cwd: REPO,
    env: process.env,
    stdout: 'pipe',
    stderr: 'inherit',
  });

  const [output, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);

  return {
    stage,
    passed: exitCode === 0,
    output: readable(output),
    seconds: (performance.now() - started) / 1000,
  };
};

const main = async () => {
  if (process.argv.length > 2) {
    console.error('Usage: bun run check');
    process.exit(2);
  }

  // Colour and the line that says what's running only reach a person's terminal, never a log.
  const live = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  const started = performance.now();
  const results: Result[] = [];

  // Every stage runs after one fails, so one run reports everything that's broken.
  for (const stage of STAGES) {
    if (live) process.stdout.write(`\u001B[2m… ${stage.name}\u001B[0m`);

    const result = await run(stage);

    if (live) process.stdout.write('\r\u001B[2K');

    console.log(report(result, live));
    results.push(result);
  }

  console.log(`\n${summary(results, (performance.now() - started) / 1000)}`);
  process.exit(results.every(({ passed }) => passed) ? 0 : 1);
};

if (import.meta.main) await main();
