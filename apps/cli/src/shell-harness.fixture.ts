import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import type { View } from '@visor/cli-shared/types/view';
import { z } from 'zod';

const exec = promisify(execFile);
const DRIVER = resolve(__dirname, 'shell-driver.fixture.tsx');

export type ShellScript = {
  width: number;
  height: number;
  keys?: { key: string; ctrl?: boolean }[];
  view?: View;
  settleMs?: number;
};

const resultSchema = z.object({
  frames: z.array(z.string()),
  runs: z.array(z.array(z.array(z.object({ text: z.string(), fg: z.string() })))),
});

export const renderShellRuns = async ({ keys = [], ...script }: ShellScript, cwd?: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-shell-render-'));
  const home = join(directory, 'home');

  await mkdir(home);

  try {
    const { stdout } = await exec(process.execPath, [DRIVER, JSON.stringify({ ...script, keys })], {
      cwd: cwd ?? directory,
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        HOME: home,
        XDG_CONFIG_HOME: join(home, '.config'),
        XDG_CACHE_HOME: join(home, '.cache'),
        PATH: cwd ? (process.env.PATH ?? '') : join(directory, 'bin'),
      },
    });

    return resultSchema.parse(JSON.parse(stdout.trim().split('\n').at(-1) ?? '{}'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

export const renderShell = async (script: ShellScript, cwd?: string) =>
  (await renderShellRuns(script, cwd)).frames;
