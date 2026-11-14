import { expect, test } from 'bun:test';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { installGitHooks } from './git-hooks';

const repository = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-git-hooks-'));

  Bun.spawnSync(['git', 'init', '--quiet', root], { env: process.env });

  return root;
};

test('installs the staged pre-commit once, replaces the pre-move one, keeps a hand-written one, and skips a folder without git', async () => {
  const root = await repository();
  const hook = join(root, '.git/hooks/pre-commit');

  try {
    expect(await installGitHooks(root)).toBe('installed');
    expect(await Bun.file(hook).text()).toContain('fmt --staged');
    expect((await stat(hook)).mode & 0o111).toBeTruthy();
    expect(await installGitHooks(root)).toBe('installed');

    await writeFile(hook, '#!/bin/sh\n# Installed by src/build/git-hooks.ts on bun install.\n');
    expect(await installGitHooks(root)).toBe('installed');
    expect(await Bun.file(hook).text()).toContain('tooling/statement-spacing.ts');

    await writeFile(hook, '#!/bin/sh\necho mine\n');
    expect(await installGitHooks(root)).toBe('kept');
    expect(await Bun.file(hook).text()).toContain('echo mine');

    const plain = await mkdtemp(join(tmpdir(), 'pi-no-git-'));

    expect(await installGitHooks(plain)).toBe('skipped');
    await rm(plain, { recursive: true, force: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
