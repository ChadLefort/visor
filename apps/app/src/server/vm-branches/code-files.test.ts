import { afterEach, expect, it } from 'bun:test';

import { commitIn, gitAt, makeRepo, removeRepos } from '~/server/git/repo.fixture';

import { codeFilesIn } from './code-files';

afterEach(removeRepos);

it('lists what a branch adds or changes that can run by itself, at any depth', async () => {
  const { path } = await makeRepo({ 'package.json': '{}', '.husky/old': 'x', 'src/a.ts': '1' });

  const expected = [
    '.github/workflows/ci.yml',
    '.husky/pre-push',
    '.vscode/tasks.json',
    'Dockerfile.dev',
    'apps/web/package.json',
    'apps/web/vite.config.ts',
    'odd\nname/.envrc',
  ];

  gitAt(path, 'checkout', '-q', '-b', 'work');
  gitAt(path, 'rm', '-q', '.husky/old');
  await commitIn(path, 'Work', {
    ...Object.fromEntries(expected.map((file) => [file, 'x'])),
    'src/a.ts': '2',
    'docs/package.json.md': 'x',
    'src/config.ts': 'x',
  });
  gitAt(path, 'checkout', '-q', 'main');
  await commitIn(path, 'Main moved', { Makefile: 'x' });

  expect((await codeFilesIn(path, 'main', 'work')).toSorted()).toEqual(expected.toSorted());
  expect(await codeFilesIn(path, 'work', 'work')).toEqual([]);
  await expect(codeFilesIn(path, 'main', '--output=x')).rejects.toThrow('isn’t here');
});
