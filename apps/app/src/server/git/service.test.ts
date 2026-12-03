import { expect, test } from 'bun:test';

import { gitPanel, makeRepo, removeRepos } from './repo.fixture';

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
