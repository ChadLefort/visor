import { expect, test } from 'bun:test';

import runs from './cron-runs.fixtures.json';
import { cronRunFailed, cronRunLabel, cronScheduleProblem, CronSchema } from './crons';
import type { CronSchedule } from './crons';
import cases from './crons.fixtures.json';

test.each(cases)('names the problem in %j', ({ schedule, problem }) => {
  expect<string | null>(cronScheduleProblem(schedule as CronSchedule) ?? null).toBe(problem);
});

const RunSchema = CronSchema.shape.runs.def.element;

test.each(runs)('labels and judges the run in %j', ({ run, label, failed }) => {
  const parsed = RunSchema.parse(run);

  expect(cronRunLabel(parsed)).toBe(label);
  expect(cronRunFailed(parsed)).toBe(failed);
});
