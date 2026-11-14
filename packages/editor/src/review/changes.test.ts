import { expect, it } from 'bun:test';

import { splitLines } from '../git/lines';
import { acceptedLines, changedBy, rejectedLines, reviewChanges } from './changes';

const LOOKED = splitLines('a\nb\nc\nd\ne\nf\n');

it('finds each difference, known by where it starts in what you looked at', () => {
  const now = splitLines('a\nB\nc\nnew\nd\nf\n');

  expect(reviewChanges(LOOKED, now)).toEqual([
    { kind: 'changed', first: 2, last: 2, old: ['b'], at: 1, id: 'review-1' },
    { kind: 'added', first: 4, last: 4, old: [], at: 3, id: 'review-3' },
    { kind: 'removed', first: 6, last: 5, old: ['e'], at: 4, id: 'review-4' },
  ]);
});

it('keeps a change’s id when a change above it grows, so it doesn’t get drawn again', () => {
  const first = reviewChanges(LOOKED, splitLines('a\nB\nc\nd\nE\nf\n'));
  const later = reviewChanges(LOOKED, splitLines('a\nB\nB2\nB3\nc\nd\nE\nf\n'));

  expect(later.map(({ id }) => id)).toEqual(first.map(({ id }) => id));
});

it('finds nothing when it’s the same', () => {
  expect(reviewChanges(LOOKED, LOOKED)).toEqual([]);
});

it('puts back any of the changes, and all of them gets back what you looked at', () => {
  const now = splitLines('a\nB\nc\nnew\nd\nf\n');
  const changes = reviewChanges(LOOKED, now);

  expect(rejectedLines(now, [changes[1]!]).join('\n')).toBe('a\nB\nc\nd\nf\n');
  expect(rejectedLines(now, [changes[2]!]).join('\n')).toBe('a\nB\nc\nnew\nd\ne\nf\n');
  expect(rejectedLines(now, changes)).toEqual([...LOOKED]);
});

it('puts back a change at the very end of a file with no last newline', () => {
  const looked = splitLines('a\nb');
  const now = splitLines('a');
  const changes = reviewChanges(looked, now);

  expect(rejectedLines(now, changes)).toEqual(['a', 'b']);
});

it('handles more lines than a call can take as arguments', () => {
  const old = Array.from({ length: 200_000 }, (_, index) => `line ${index}`);
  const now = ['first', 'last'];
  const changes = reviewChanges(['first', ...old, 'last'], now);

  expect(changes).toHaveLength(1);
  expect(rejectedLines(now, changes)).toHaveLength(200_002);
});

it('takes a change into what you looked at, so only the others still differ', () => {
  const now = splitLines('a\nB\nc\nd\nE\nE2\nf\n');
  const [first, second] = reviewChanges(LOOKED, now);

  expect(second).toBeDefined();

  const takenFirst = acceptedLines(LOOKED, now, first!);

  expect(reviewChanges(takenFirst, now).map(({ old }) => old)).toEqual([['e']]);

  const takenSecond = acceptedLines(LOOKED, now, second!);

  expect(reviewChanges(takenSecond, now).map(({ old }) => old)).toEqual([['b']]);
});

it('reads as one change past the diff’s limit, which still all goes back', () => {
  const looked = Array.from({ length: 3000 }, (_, index) => `old ${index}`);
  const now = Array.from({ length: 3000 }, (_, index) => `new ${index}`);
  const changes = reviewChanges(looked, now);

  expect(changes).toHaveLength(1);
  expect(rejectedLines(now, changes)).toEqual(looked);
});

it('names who did it only while it can’t have been anyone else', () => {
  expect(changedBy({ count: 0 }, 'Fix it')).toBe('Fix it');
  expect(changedBy({ count: 0 }, undefined)).toBeUndefined();
  expect(changedBy({ count: 2, by: 'Fix it' }, 'Fix it')).toBe('Fix it');
  expect(changedBy({ count: 2, by: 'Fix it' }, 'Another')).toBeUndefined();
  expect(changedBy({ count: 2, by: 'Fix it' }, undefined)).toBeUndefined();
  // Earlier changes nobody could name stay that way, whoever's running now.
  expect(changedBy({ count: 2 }, 'Fix it')).toBeUndefined();
});
