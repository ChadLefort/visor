import { isSkippedLine } from '@visor/shared/build/skipped';

import { HEALTH_SCORE } from './check-output';

// oxlint-disable-next-line visor/comments -- CI's checks.yml runs these stages as steps of its own
/**
 * The stages of `bun run check`, in order, each a package script a person can run on its own. CI's
 * check job runs each as a step of its own, and tooling/check/checks-workflow.test.ts holds it to this.
 */
export const STAGES = [
  { script: 'check:types', name: 'types' },
  { script: 'check:format', name: 'formatting' },
  { script: 'check:generated', name: 'generated files' },
  { script: 'lint', name: 'lint' },
  { script: 'fallow:gate', name: 'health and dead code' },
  { script: 'fallow:affected', name: 'changed code' },
  { script: 'check:compiler', name: 'React Compiler' },
  { script: 'check:budgets', name: 'size budgets' },
  { script: 'check:docs', name: 'docs commands' },
] as const;

export type Stage = (typeof STAGES)[number];

export type Result = { stage: Stage; passed: boolean; output: string; seconds: number };

const isNote = (line: string) => isSkippedLine(line) || line.startsWith(HEALTH_SCORE);

const WIDTH = Math.max(...STAGES.map(({ name }) => name.length));

const style = (code: number) => (text: string) => `\u001B[${code}m${text}\u001B[0m`;
const plain = (text: string) => text;

const seconds = (value: number) => `${value.toFixed(1)}s`;

export const report = (result: Result, colour: boolean) => {
  const [green, red, dim] = colour ? [style(32), style(31), style(2)] : [plain, plain, plain];
  const mark = result.passed ? green('✓') : red('✗');
  const lines = result.output.split('\n');
  const notes = result.passed ? lines.filter(isNote) : [];

  const headline = [
    `${mark} ${result.stage.name.padEnd(WIDTH)}`,
    ...notes.map((note) => note.replace(/\.$/, '')),
    dim(seconds(result.seconds)),
  ].join('  ');

  if (result.passed) return headline;

  const output = result.output ? lines.map((text) => (text ? `  ${text}` : '')) : [];

  return [headline, ...output, `  Run it again: bun run ${result.stage.script}`].join('\n');
};

export const summary = (results: Result[], total: number) => {
  const failed = results.filter(({ passed }) => !passed).map(({ stage }) => stage.name);

  if (failed.length === 0) return `All ${results.length} checks passed in ${seconds(total)}.`;

  return `${failed.length} of ${results.length} checks failed in ${seconds(total)}: ${failed.join(', ')}.`;
};
