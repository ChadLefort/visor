import { expect, test } from 'bun:test';

import { gitCommand, gitScripts } from './git-command';

test('keeps git options, repeated working directories and push arguments separate', () => {
  expect(
    gitCommand([
      'git',
      '-C',
      '/repo',
      '-C',
      'nested',
      '--no-pager',
      'push',
      '-u',
      'origin',
      'HEAD',
    ]),
  ).toEqual({
    subcommand: 'push',
    args: ['-u', 'origin', 'HEAD'],
    plain: true,
    dirs: ['/repo', 'nested'],
    options: ['-C', '/repo', '-C', 'nested', '--no-pager'],
  });
  expect(gitCommand(['git', '-c', 'alias.p=push', 'p']).plain).toBe(false);
});

test.each([
  [
    ['git', 'rebase', '-x', 'git status', '--exec=git diff', 'main'],
    ['git status', 'git diff'],
  ],
  [['git', 'submodule', 'foreach', '--recursive', 'git', 'status'], ['git status']],
  [['git', 'bisect', 'run', 'bun', 'test'], ['bun test']],
  [['git', 'show', 'a message about git push'], []],
])('extracts scripts git runs from %j', (words, scripts) => {
  expect(gitScripts(words)).toEqual(scripts);
});
