import { expect, test } from 'bun:test';

import { cronScheduleProblem } from './crons';
import type { CronSchedule } from './crons';
import cases from './crons.fixtures.json';

test.each(cases)('names the problem in %j', ({ schedule, problem }) => {
  expect<string | null>(cronScheduleProblem(schedule as CronSchedule) ?? null).toBe(problem);
});
