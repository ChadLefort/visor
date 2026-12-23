import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { TIME_ZONE } from '../checks/dates';
import { runFolders } from '../isolation/folders';
import { launch } from '../isolation/launch';
import { loadRun } from '../results/record';
import { runReport } from '../results/report';
import { pickCases } from './pick';
import { PlanSchema, SUITES } from './plan';

const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'claude-opus-5-6' },
    suite: { type: 'string', default: 'tools' },
    only: { type: 'string' },
    reps: { type: 'string', default: '1' },
    'at-once': { type: 'string', default: '2' },
    codemode: { type: 'string', default: 'on' },
    'held-out': { type: 'boolean', default: false },
    label: { type: 'string' },
  },
});

const commit = await Bun.$`git describe --always --dirty`.cwd(import.meta.dir).text();
const started = new Date().toISOString().slice(0, 16).replaceAll(':', '');

const plan = PlanSchema.parse({
  ...values,
  atOnce: values['at-once'],
  heldOut: values['held-out'],
  label: values.label ?? `${started}-${values.suite}-${values.model}`,
  commit: commit.trim(),
});

pickCases(SUITES[plan.suite], plan);

const exitCode = await launch(resolve(import.meta.dir, 'worker.ts'), plan, {
  folders: runFolders(plan.label),
  timeZone: TIME_ZONE,
});

console.log(`\n${runReport(await loadRun(plan.label))}`);
process.exit(exitCode);
