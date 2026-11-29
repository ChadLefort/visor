import { afterEach, expect, test } from 'bun:test';

import { createAuthorsReader } from './authors';
import { readRefs } from './refs';
import { gitAt, makeRepo, removeRepos, setGitIdentity } from './repo.fixture';
import { gitIn } from './run';

setGitIdentity();

afterEach(removeRepos);

const commitBy = (path: string, author: string, date: string) =>
  gitAt(path, 'commit', '-q', '--allow-empty', `--author=${author}`, `--date=${date}`, '-m', date);

test('authors are listed by their latest commit, not by how many they made', async () => {
  const { path } = await makeRepo();

  for (const day of ['01', '02', '03', '04', '05']) {
    commitBy(path, 'Doug Rattmann <doug@aperture.example>', `2026-10-${day}T10:00:00Z`);
  }

  commitBy(path, 'Cave Johnson <cave@aperture.example>', '2026-11-10T10:00:00Z');
  commitBy(path, 'Chell <chell@aperture.example>', '2026-11-20T10:00:00Z');

  const authorsPage = createAuthorsReader();
  const git = gitIn(path);
  const page = await authorsPage(git, await readRefs(git), { query: '' });

  expect(page.authors.map(({ email }) => email).slice(1)).toEqual([
    'chell@aperture.example',
    'cave@aperture.example',
    'doug@aperture.example',
  ]);

  const searched = await authorsPage(git, await readRefs(git), { query: 'APERTURE' });

  expect(searched.authors.map(({ name }) => name)).toEqual([
    'Chell',
    'Cave Johnson',
    'Doug Rattmann',
  ]);
});
