import { expect, test } from 'bun:test';
import { join } from 'node:path';

import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { STAGES } from './check-stages';

const ManifestSchema = z.object({ scripts: z.record(z.string(), z.string()) });

const manifest = ManifestSchema.parse(await Bun.file(join(ROOT, 'package.json')).json());

const JobSchema = z.object({
  'runs-on': z.string(),
  steps: z.array(z.object({ name: z.optional(z.string()), run: z.optional(z.string()) })),
});

const WorkflowSchema = z.object({
  jobs: z.catchall(z.object({ check: JobSchema, mac: JobSchema }), JobSchema),
});

const workflow = WorkflowSchema.parse(
  Bun.YAML.parse(
    await Bun.file(join(import.meta.dir, '../../.github/workflows/checks.yml')).text(),
  ),
);

test("the workflow's check job runs every part of bun run check, in its order", () => {
  const parts = STAGES.map(({ script }) => `bun run ${script}`);
  const runs = workflow.jobs.check.steps.flatMap(({ run }) => (run ? [run.trim()] : []));

  expect(manifest.scripts.check).toBe('bun tooling/check/check.ts');
  expect(STAGES.every(({ script }) => Object.hasOwn(manifest.scripts, script))).toBe(true);
  expect(runs.filter((run) => parts.includes(run))).toEqual(parts);
});

test('only the jobs that need a Mac ask for one', () => {
  const onMacs = Object.entries(workflow.jobs).flatMap(([name, job]) =>
    job['runs-on'].startsWith('ubuntu-') ? [] : [name],
  );

  expect(onMacs).toEqual(['mac']);
});

test('the Mac runs what the check and test jobs skip on Linux', () => {
  const runs = workflow.jobs.mac.steps.flatMap(({ run }) => (run ? [run.trim()] : []));

  expect(runs).toEqual([
    'bun tooling/ios/swift.ts format --check',
    'bun tooling/ios/swift.ts lint',
    'bun tooling/test-lanes/test-lanes.ts --parallel=1 --mac',
  ]);
  expect(manifest.scripts['check:format']).toContain(runs[0] ?? '');
  expect(manifest.scripts.lint).toContain(runs[1] ?? '');
});
