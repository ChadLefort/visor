import { expect, test } from 'bun:test';

import { parsed, shellCommandWords } from './shell-execution';

test.each([
  ['env -u TOKEN timeout 5 git -C repo status', [['git', '-C', 'repo', 'status']]],
  [
    "sh -c 'cd repo && git push'",
    [
      ['sh', '-c', 'cd repo && git push'],
      ['cd', 'repo'],
      ['git', 'push'],
    ],
  ],
  [
    "git rebase --exec 'git status' main",
    [
      ['git', 'rebase', '--exec', 'git status', 'main'],
      ['git', 'status'],
    ],
  ],
  [
    'find src -exec git show {} \\;',
    [
      ['find', 'src', '-exec', 'git', 'show', '{}', ';'],
      ['git', 'show', '$(found)'],
    ],
  ],
  [
    'printf x | xargs git show',
    [
      ['printf', 'x'],
      ['git', 'show', '$(xargs input)'],
    ],
  ],
])('expands executable words in %s', (script, words) => {
  expect(shellCommandWords(script)).toEqual(words);
});

// With assignments read, `$x` is its value until something that could change it, when it's unknown.
test.each([
  ['x=main; git log $x', ['git', 'log', 'main']],
  ['x=main; echo hi; git log "$x"', ['git', 'log', 'main']],
  ['x=main; if true; then git log $x; fi', ['git', 'log', 'main']],
  ['x=main; (git log $x)', ['git', 'log', 'main']],
  ['x=main; echo "$(git log $x)"', ['git', 'log', 'main']],
  ['x=main; read x; git log $x', ['git', 'log', '$x']],
  ['x=main; export x=other; git log $x', ['git', 'log', '$x']],
  ['x=main; : "${x:=other}"; git log $x', ['git', 'log', '$x']],
  ['x=main; printf -v x other; git log $x', ['git', 'log', '$x']],
  ['x=main; x=$y; git log $x', ['git', 'log', '$x']],
  ['x=main; x+=y; git log $x', ['git', 'log', '$x']],
  ['x=main & git log $x', ['git', 'log', '$x']],
  ['x=main | cat; git log $x', ['git', 'log', '$x']],
  ['x=main; true && x=other; git log $x', ['git', 'log', '$x']],
  ['x=main; if true; then x=other; fi; git log $x', ['git', 'log', '$x']],
  ['x=main; while true; do git log $x; x=other; done', ['git', 'log', '$x']],
  ['x=main; case a in a) x=other ;& b) git log $x;; esac', ['git', 'log', '$x']],
  ['x=main; echo $(x=other); git log $x', ['git', 'log', '$x']],
  ['x="a b"; git log $x', ['git', 'log', '$x']],
  ['IFS=,; x=main; git log $x', ['git', 'log', '$x']],
])('reads assignments in %s', (script, words) => {
  expect(parsed(script, true, true).map((command) => command.words)).toContainEqual(words);
});

test('reads assignments only when asked', () => {
  expect(parsed('x=main; git log $x').map((command) => command.words)).toContainEqual([
    'git',
    'log',
    '$x',
  ]);
});
