import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import lockfile from 'proper-lockfile';

import { withJsonFileLock } from './json-file';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const file = () => {
  const directory = mkdtempSync(join(tmpdir(), 'visor-json-lock-'));

  directories.push(directory);

  return join(directory, 'state.json');
};

test('a locked update answers with its result, and its own failure reaches the caller', async () => {
  const path = file();

  expect(await withJsonFileLock(path, async () => 'saved')).toBe('saved');
  await expect(
    withJsonFileLock(path, async () => {
      throw new Error('fixture update failed');
    }),
  ).rejects.toThrow('fixture update failed');
  // Either way the lock is let go for the next update.
  expect(await lockfile.check(path, { realpath: false })).toBe(false);
});
