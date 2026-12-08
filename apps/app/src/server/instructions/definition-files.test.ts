import { afterEach, expect, test } from 'bun:test';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFile, renameFile } from './definition-files';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const temporary = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-definition-files-'));

  directories.push(root);

  return root;
};

test('a new file makes its directory, and never lands on a name already there', async () => {
  const directory = join(await temporary(), 'agents');

  await createFile(directory, 'Docs', 'Docs');
  expect(await readFile(join(directory, 'Docs.md'), 'utf8')).toBe('Docs');
  await expect(createFile(directory, 'docs', 'Other')).rejects.toThrow(
    'docs is already in that directory.',
  );
  expect(await readFile(join(directory, 'Docs.md'), 'utf8')).toBe('Docs');
});

test('a rename moves only the link, and never lands on a name already there', async () => {
  const root = await temporary();
  const dotfiles = join(root, 'dotfiles');
  const directory = join(root, 'agents');

  await mkdir(dotfiles);
  await mkdir(directory);
  await writeFile(join(dotfiles, 'Reviewer.md'), 'Review.');
  await writeFile(join(directory, 'Other.md'), 'Other.');
  await symlink(join(dotfiles, 'Reviewer.md'), join(directory, 'Reviewer.md'));

  await expect(renameFile(join(directory, 'Reviewer.md'), 'OTHER')).rejects.toThrow(
    'OTHER is already in that directory.',
  );
  await renameFile(join(directory, 'Reviewer.md'), 'REVIEWER');
  await renameFile(join(directory, 'REVIEWER.md'), 'Critic');
  expect((await lstat(join(directory, 'Critic.md'))).isSymbolicLink()).toBe(true);
  expect(await readFile(join(dotfiles, 'Reviewer.md'), 'utf8')).toBe('Review.');
});
