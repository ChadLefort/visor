import { afterEach, expect, test } from 'bun:test';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writeFileAtomic, writeFileAtomicSync } from './write-atomic.node';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const directory = async () => {
  const path = await mkdtemp(join(tmpdir(), 'pi-atomic-'));

  directories.push(path);

  return path;
};

test.each([
  ['async', writeFileAtomic],
  ['sync', writeFileAtomicSync],
] as const)(
  '%s writes replace the file whole, private unless asked otherwise',
  async (_, write) => {
    const dir = await directory();
    const path = join(dir, 'settings.json');

    await writeFile(path, 'old');
    await write(path, 'new');
    expect(await readFile(path, 'utf8')).toBe('new');
    expect((await lstat(path)).mode & 0o777).toBe(0o600);

    await write(path, new Uint8Array([1, 2, 3]), 0o644);
    expect([...(await readFile(path))]).toEqual([1, 2, 3]);
    expect((await lstat(path)).mode & 0o777).toBe(0o644);
    expect(await readdir(dir)).toEqual(['settings.json']);
  },
);

test.each([
  ['async', writeFileAtomic],
  ['sync', writeFileAtomicSync],
] as const)('%s writes replace a link rather than writing through it', async (_, write) => {
  const dir = await directory();
  const outside = join(dir, 'outside.txt');
  const path = join(dir, 'MEMORY.md');

  await writeFile(outside, 'keep');
  await symlink(outside, path);
  await write(path, 'note');

  expect(await readFile(outside, 'utf8')).toBe('keep');
  expect((await lstat(path)).isSymbolicLink()).toBe(false);
  expect(await readFile(path, 'utf8')).toBe('note');
});

test('a failed write leaves the old file and no temporary one behind', async () => {
  const dir = await directory();
  const path = join(dir, 'taken');

  await mkdir(path);

  await expect(writeFileAtomic(path, 'new')).rejects.toThrow();
  expect(() => writeFileAtomicSync(path, 'new')).toThrow();
  expect(await readdir(dir)).toEqual(['taken']);
});
