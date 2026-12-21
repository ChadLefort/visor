import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { utimes } from 'node:fs/promises';
import { join } from 'node:path';

import { gitAt, gitPanel, makeRepo, removeRepos, writeIn } from './repo.fixture';

test('a checkout whose directory is gone is not found, rather than a Git that failed', async () => {
  const { path } = await makeRepo();
  const { git } = gitPanel('passes');

  expect(await git.status({ folder: path })).toMatchObject({ staged: [], unstaged: [] });

  await removeRepos();

  await expect(git.status({ folder: path })).rejects.toMatchObject({
    status: 404,
    message: 'This checkout is gone. Its directory was moved or deleted.',
  });
});

test('status shows what an action here changed at once, though it reuses a read for a moment', async () => {
  const { root, path } = await makeRepo();
  const { git } = gitPanel(join(root, 'passes'));
  const directory = { folder: path };

  await Bun.write(join(path, 'new.txt'), 'new\n');

  expect((await git.status(directory)).unstaged.map((file) => file.path)).toEqual(['new.txt']);

  await git.action(directory, {
    action: { kind: 'stage', selection: { paths: ['new.txt'] } },
    override: false,
  });

  const status = await git.status(directory);

  expect(status.staged.map((file) => file.path)).toEqual(['new.txt']);
  expect(status.unstaged).toEqual([]);
});

const probeCommand = (marker: string) => `touch '${marker}' && cat`;

const filteredRepo = async () => {
  const { root, path } = await makeRepo({
    '.gitattributes': 'a.txt filter=probe\n',
    'a.txt': 'one\n',
  });

  return { path, marker: join(root, 'filter-ran'), git: gitPanel(join(root, 'passes')).git };
};

test('a clean filter added later through an included config file never runs in a diff', async () => {
  const { path, marker, git } = await filteredRepo();
  const included = join(path, '..', 'included.gitconfig');

  gitAt(path, 'config', 'include.path', included);
  await writeIn(path, 'a.txt', 'two\n');
  await git.file({ folder: path }, 'a.txt', 'unstaged');

  await Bun.write(included, `[filter "probe"]\n\tclean = ${probeCommand(marker)}\n`);
  await git.file({ folder: path }, 'a.txt', 'unstaged');

  expect(existsSync(marker)).toBe(false);
});

test('status never runs a clean filter on a file whose contents it has to check', async () => {
  const { path, marker, git } = await filteredRepo();
  const later = new Date(Date.now() + 60_000);

  gitAt(path, 'config', 'filter.probe.clean', probeCommand(marker));
  // oxlint-disable-next-line visor/comments -- Git rereads a same-size file with a new mtime
  // A new mtime with the same size makes Git read the file through its filter to compare it.
  await utimes(join(path, 'a.txt'), later, later);

  expect(await git.status({ folder: path })).toMatchObject({ unstaged: [] });
  expect(existsSync(marker)).toBe(false);
});

test('a clean filter whose name contains = never runs during status or diff', async () => {
  const { root, path } = await makeRepo({
    '.gitattributes': '* filter=a=b\n',
    'a.txt': 'one\n',
  });

  const marker = join(root, 'equals-filter-ran');
  const { git } = gitPanel(join(root, 'passes'));
  const later = new Date(Date.now() + 60_000);

  gitAt(path, 'config', 'filter.a=b.clean', probeCommand(marker));
  await utimes(join(path, 'a.txt'), later, later);

  expect(await git.status({ folder: path })).toMatchObject({ unstaged: [] });

  await writeIn(path, 'a.txt', 'two\n');
  await git.file({ folder: path }, 'a.txt', 'unstaged');

  expect(existsSync(marker)).toBe(false);
});
