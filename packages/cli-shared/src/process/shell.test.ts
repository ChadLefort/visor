import { expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { runCapture, runForeground } from '@visor/cli-shared/process/shell';

it('a foreground command that ends on Ctrl-C counts as a clean exit, and other codes pass through', async () => {
  expect(await runForeground('sh', ['-c', 'exit 130'])).toBe(0);
  expect(await runForeground('sh', ['-c', 'exit 2'])).toBe(2);
  expect(await runForeground('visor-missing-binary', [])).toBe(1);
});

it('captures output and the exit code in the directory and environment it is given', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-shell-'));

  try {
    expect(
      await runCapture('sh', ['-c', 'pwd; echo "$FOO" >&2; exit 3'], {
        cwd: directory,
        env: { FOO: 'bar' },
      }),
    ).toEqual({ exitCode: 3, stdout: await realpath(directory), stderr: 'bar' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('reports a command that could not start as exit 1', async () => {
  expect((await runCapture('visor-missing-binary', [])).exitCode).toBe(1);
});

it("keeps the owner's NO_COLOR and the shell wrapper's file out of a child's environment", async () => {
  const originalEnv = { ...process.env };

  process.env.NO_COLOR = '1';
  process.env.VISOR_CD_FILE = '/tmp/visor-cd.fixture';

  try {
    const said = await runCapture('sh', ['-c', 'echo "${NO_COLOR-unset} ${VISOR_CD_FILE-unset}"']);

    expect(said.stdout).toBe('unset unset');
  } finally {
    restoreEnv(originalEnv);
  }
});
