import { expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isSkippedLine } from '@visor/shared/build/skipped';

const withoutFallow = (check: string, ci?: string) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(
    [process.execPath, join(import.meta.dir, 'fallow-check.ts'), check],
    { env: { HOME: tmpdir(), PATH: '/usr/bin:/bin', ...(ci ? { CI: ci } : {}) } },
  );

  return { exitCode, stdout: stdout.toString().trim(), stderr: stderr.toString() };
};

test.each(['fallow:gate', 'fallow:affected'])(
  '%s is skipped with how to install Fallow where it is missing, and fails in CI',
  (check) => {
    const here = withoutFallow(check);

    expect(here.exitCode).toBe(0);
    expect(here.stdout.split('\n')).toHaveLength(1);
    expect(isSkippedLine(here.stdout)).toBe(true);
    expect(here.stdout).toContain('bun add --global fallow');

    expect(withoutFallow(check, 'true')).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining('bun add --global fallow'),
    });
  },
);

test('CI installs the Fallow version the skipped line names', async () => {
  const workflow = await Bun.file(
    join(import.meta.dir, '../../.github/workflows/checks.yml'),
  ).text();

  const install = withoutFallow('fallow:gate').stdout.match(/bun add --global fallow@\S+/)?.[0];

  expect(install).toBeDefined();
  expect(workflow).toContain(`run: ${install}\n`);
});
