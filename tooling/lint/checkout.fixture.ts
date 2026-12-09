import { spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const gitIn = (cwd: string, args: string[]) => {
  const result = Bun.spawnSync(['git', '-C', cwd, ...args], {
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });

  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
  }

  return result.stdout.toString();
};

export const writeFiles = (cwd: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
};

export const inCheckout = async <T>(
  files: Record<string, string>,
  use: (cwd: string) => T | Promise<T>,
) => {
  const cwd = mkdtempSync(join(tmpdir(), 'visor-lint-'));

  try {
    gitIn(cwd, ['init', '--quiet']);
    writeFiles(cwd, files);

    return await use(cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
};

export const lintResult = async (lint: () => number | Promise<number>) => {
  const printed = spyOn(console, 'error').mockImplementation(() => {});

  try {
    const code = await lint();

    return { code, output: printed.mock.calls.map((args) => args.join(' ')).join('\n') };
  } finally {
    printed.mockRestore();
  }
};
