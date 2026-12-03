import { afterEach, expect, it, setSystemTime, spyOn } from 'bun:test';
import { rmSync } from 'node:fs';
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as native from '~/server/files/native';

import { findEmptyDirectories } from './empty-directories';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
});

const repository = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-empty-'));

  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src/lib'), { recursive: true });
  await writeFile(join(root, '.gitignore'), 'dist/\nbuild\n.DS_Store\n');
  await writeFile(join(root, 'src/app.ts'), 'app\n');
  await writeFile(join(root, 'src/lib/util.ts'), 'util\n');
  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  return root;
};

const LISTED = ['.gitignore', 'src/app.ts', 'src/lib/util.ts'];

it('finds real empty directories, however deep, but not what holds something else', async () => {
  const root = await repository();

  await mkdir(join(root, 'empty'));
  await mkdir(join(root, 'src/also'));
  await mkdir(join(root, 'nested/only/folders'), { recursive: true });
  await mkdir(join(root, 'unlisted'));
  await writeFile(join(root, 'unlisted/not-indexed.txt'), 'x');
  await mkdir(join(root, 'finder'));
  await writeFile(join(root, 'finder/.DS_Store'), 'x');

  expect(await findEmptyDirectories(root, LISTED)).toEqual([
    'empty',
    'finder',
    'nested/only/folders',
    'src/also',
  ]);
});

it('leaves out what Git ignores, .git in any case, and links', async () => {
  const root = await repository();
  const outside = await mkdtemp(join(tmpdir(), 'visor-empty-outside-'));

  cleanups.push(() => rmSync(outside, { recursive: true, force: true }));
  await mkdir(join(root, 'dist/inner'), { recursive: true });
  await mkdir(join(root, 'build'));
  await mkdir(join(root, 'src/.GIT'));
  await mkdir(join(root, '.git/empty-in-git'));
  await symlink(outside, join(root, 'out'));

  expect(await findEmptyDirectories(root, LISTED)).toEqual([]);
});

it('works outside a repository, where nothing is ignored', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-empty-plain-'));

  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  await mkdir(join(root, 'empty'));
  await writeFile(join(root, 'file.txt'), 'x');

  expect(await findEmptyDirectories(root, ['file.txt'])).toEqual(['empty']);
});

// Frozen time, so the walk's 1.5 second budget is the test's to spend rather than the machine's.
const countingReads = (onRead: (reads: number) => void = () => {}) => {
  const original = native.nativeEntries;
  const counted = { reads: 0 };

  setSystemTime(Date.now());

  const entries = spyOn(native, 'nativeEntries').mockImplementation((fd) => {
    counted.reads += 1;
    onRead(counted.reads);

    return original(fd);
  });

  cleanups.push(() => {
    entries.mockRestore();
    setSystemTime();
  });

  return counted;
};

const largeTree = async () => {
  const root = await repository();
  const directories = Array.from({ length: 3000 }, (_, at) => `pkg/${at % 50}/m${at}`);

  await Promise.all(
    directories.map((directory) => mkdir(join(root, directory), { recursive: true })),
  );

  const files = directories.map((directory) => `${directory}/index.ts`);

  await Promise.all(files.map((file) => writeFile(join(root, file), 'x')));
  await mkdir(join(root, 'pkg/7/fresh'));

  return { root, listed: [...LISTED, ...files] };
};

// oxlint-disable-next-line visor/comments
// How fast the walk is lives in `empty-directories.bench.ts`; this proves the work it does.
it('reads each directory of a large tree once', async () => {
  const { root, listed } = await largeTree();
  const counted = countingReads();

  expect(await findEmptyDirectories(root, listed)).toEqual(['pkg/7/fresh']);
  // oxlint-disable-next-line visor/comments
  // The root, src, src/lib, pkg, its 50 groups, their 3000 packages and the one empty directory.
  expect(counted.reads).toBe(3055);
});

it('gives up once its time is spent, rather than holding up the listing', async () => {
  const { root, listed } = await largeTree();

  const counted = countingReads((reads) => {
    if (reads === 100) setSystemTime(Date.now() + 1501);
  });

  expect(await findEmptyDirectories(root, listed)).toEqual([]);
  expect(counted.reads).toBe(100);
});

it('lets other work run while it reads a wide level of directories', async () => {
  const root = await repository();
  const original = native.nativeEntries;
  const seen: number[] = [];
  let reads = 0;

  await Promise.all(
    Array.from({ length: 300 }, (_, index) =>
      mkdir(join(root, `wide/${index}`), { recursive: true }),
    ),
  );

  const entries = spyOn(native, 'nativeEntries').mockImplementation((fd) => {
    reads++;

    return original(fd);
  });

  const tick = setInterval(() => seen.push(reads), 0);

  try {
    expect(await findEmptyDirectories(root, LISTED)).toHaveLength(300);
  } finally {
    clearInterval(tick);
    entries.mockRestore();
  }

  expect(seen.some((count) => count > 10 && count < reads - 10)).toBe(true);
});
