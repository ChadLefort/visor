import { expect, test } from 'bun:test';
import { join } from 'node:path';

test("the native app's section resources are the web frame's fixtures, as tools/sections.ts writes them", () => {
  const run = Bun.spawnSync(['bun', join(import.meta.dir, 'sections.ts'), '--check'], {
    env: { ...process.env, TZ: 'UTC' },
    stderr: 'pipe',
  });

  expect({ code: run.exitCode, error: run.stderr.toString() }).toEqual({ code: 0, error: '' });
});
