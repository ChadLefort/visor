import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { checkoutFiles, git } from './repo';

test('lists tracked and untracked files on disk, leaving out ignored and deleted ones', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'checkout-files-'));

  try {
    const put = async (file: string) => {
      await mkdir(dirname(join(dir, file)), { recursive: true });
      await writeFile(join(dir, file), '');
    };

    git(dir, ['init', '-q']);
    await Promise.all(
      ['.gitignore', 'tracked.ts', 'gone/utils/old.ts', 'new/utils/fresh.ts', 'out/built.ts'].map(
        put,
      ),
    );
    await writeFile(join(dir, '.gitignore'), 'out/\n');
    git(dir, ['add', '.gitignore', 'tracked.ts', 'gone/utils/old.ts']);
    await unlink(join(dir, 'gone/utils/old.ts'));

    expect(checkoutFiles(dir).toSorted()).toEqual([
      '.gitignore',
      'new/utils/fresh.ts',
      'tracked.ts',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('narrows the list to the patterns it is given', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'checkout-files-'));

  try {
    git(dir, ['init', '-q']);
    await Promise.all(['a.browser.ts', 'a.ts'].map((file) => writeFile(join(dir, file), '')));

    expect(checkoutFiles(dir, ['*.browser.ts'])).toEqual(['a.browser.ts']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
