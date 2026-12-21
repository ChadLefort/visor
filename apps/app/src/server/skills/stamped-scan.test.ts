import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStampedScanCache } from './stamped-scan';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const tempRoot = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-stamped-scan-'));

  roots.push(root);

  return root;
};

test('reuses a scan while stamped files and folders are unchanged, then rescans on edits or expiry', async () => {
  const root = await tempRoot();
  const nested = join(root, 'nested');
  const file = join(nested, 'note.md');

  await mkdir(nested);
  await writeFile(file, 'first');

  let clock = 1000;
  let scans = 0;

  const cache = createStampedScanCache<string>({
    ttlMs: 30_000,
    now: () => clock,
  });

  const read = () =>
    cache.read(root, root, async () => {
      scans += 1;

      const text = await readFile(file, 'utf8').catch(() => '');

      return { value: text, files: text ? [file] : [] };
    });

  expect((await read()).value).toBe('first');
  expect((await read()).value).toBe('first');
  expect(scans).toBe(1);

  await writeFile(file, 'updated content');
  expect((await read()).value).toBe('updated content');
  expect(scans).toBe(2);

  clock += 30_000;
  expect((await read()).value).toBe('updated content');
  expect(scans).toBe(3);

  await rm(file);
  expect((await read()).value).toBe('');
  expect(scans).toBe(4);
});

test('caches missing roots and rescans once created, keeping entries bounded', async () => {
  const root = await tempRoot();
  const missing = join(root, 'later');
  const other = join(root, 'other');

  let scans = 0;

  const cache = createStampedScanCache<boolean>({ maxEntries: 1 });

  const read = (dir: string) =>
    cache.read(dir, dir, async () => {
      scans += 1;

      return { value: dir === missing, files: [] };
    });

  await read(missing);
  await read(missing);
  expect(scans).toBe(1);

  await mkdir(missing);
  await read(missing);
  expect(scans).toBe(2);

  await read(other);
  await read(missing);
  expect(scans).toBe(4);
});
