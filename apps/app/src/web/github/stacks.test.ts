import { expect, it } from 'bun:test';

import type { GithubPull } from '@visor/shared/github';

import { stackEntries } from './stacks';

const pull = (
  number: number,
  stack?: { number: number; position: number },
  repository = 'example/site',
) =>
  ({
    repository,
    number,
    url: `https://github.com/${repository}/pull/${number}`,
    ...(stack ? { stack: { ...stack, size: 3 } } : {}),
  }) as GithubPull;

const shape = (entries: ReturnType<typeof stackEntries>) =>
  entries.map((entry) =>
    entry.kind === 'pull' ? entry.pull.number : entry.pulls.map((item) => item.number),
  );

it('gathers a stack where its newest part is, top of the stack first', () => {
  // Newest first, as the lists sort them: part 2 of stack 7 is the most recent.
  const pulls = [
    pull(12, { number: 7, position: 2 }),
    pull(5),
    pull(11, { number: 7, position: 1 }),
    pull(13, { number: 7, position: 3 }),
  ];

  expect(shape(stackEntries(pulls))).toEqual([[13, 12, 11], 5]);
});

it('leaves a stack with only one part in view as a plain row, and keeps repositories apart', () => {
  const lone = [pull(11, { number: 7, position: 1 }), pull(5)];

  expect(shape(stackEntries(lone))).toEqual([11, 5]);

  const twoRepos = [
    pull(1, { number: 7, position: 1 }),
    pull(2, { number: 7, position: 2 }, 'example/other'),
  ];

  expect(shape(stackEntries(twoRepos))).toEqual([1, 2]);
});
