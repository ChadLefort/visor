import { expect, test } from 'bun:test';
import { join } from 'node:path';

import * as z from 'zod/mini';

import manifest from '../package.json';
import { STAGES } from './check';

const WorkflowSchema = z.object({
  jobs: z.object({
    check: z.object({
      steps: z.array(z.object({ name: z.optional(z.string()), run: z.optional(z.string()) })),
    }),
  }),
});

const workflow = WorkflowSchema.parse(
  Bun.YAML.parse(await Bun.file(join(import.meta.dir, '../.github/workflows/checks.yml')).text()),
);

// CI's check job is the local gate: each part of `bun run check`, a step of its own, in order.
test("the workflow's check job runs every part of bun run check, in its order", () => {
  const parts = STAGES.map(({ script }) => `bun run ${script}`);
  const runs = workflow.jobs.check.steps.flatMap(({ run }) => (run ? [run.trim()] : []));

  expect(manifest.scripts.check).toBe('bun tooling/check.ts');
  expect(STAGES.every(({ script }) => Object.hasOwn(manifest.scripts, script))).toBe(true);
  expect(runs.filter((run) => parts.includes(run))).toEqual(parts);
});
