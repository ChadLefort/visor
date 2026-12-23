import { describe, expect, test } from 'bun:test';

import { chatResult } from './chat-result.fixture';
import { compareChats } from './compare';

const NAMES = Array.from({ length: 12 }, (_, index) => `case-${index}`);

const chats = (replies: (index: number) => number, changes = {}) =>
  NAMES.map((name, index) => chatResult({ name, replies: replies(index), ...changes }));

const roundTrips = (comparison: ReturnType<typeof compareChats>) =>
  comparison.measures.find(({ name }) => name === 'round trips');

describe('compareChats', () => {
  test('a drop every case shares is real', () => {
    const trips = roundTrips(
      compareChats(
        chats((index) => 8 + (index % 3)),
        chats((index) => 4 + (index % 3)),
      ),
    );

    expect(trips?.noise).toBe(false);
    expect(trips?.change).toBeCloseTo(-4 / 9);
    expect(trips?.before.median).toBe(9);
  });

  test('cases that go up and down by as much are noise', () => {
    const trips = roundTrips(
      compareChats(
        chats(() => 6),
        chats((index) => (index % 2 ? 4 : 8)),
      ),
    );

    expect(trips?.noise).toBe(true);
  });

  test('a case that ran more often on one side weighs the same on both', () => {
    const slow = chatResult({ name: 'slow', replies: 10 });
    const quick = chatResult({ name: 'quick', replies: 2 });

    expect(roundTrips(compareChats([slow, quick], [slow, slow, slow, quick]))?.change).toBe(0);
  });

  test('leaves out cases only one side has', () => {
    const shared = chatResult({ name: 'both' });

    expect(compareChats([shared, chatResult({ name: 'old' })], [shared]).cases).toBe(1);
    expect(() => compareChats([chatResult({ name: 'old' })], [shared])).toThrow(
      'no case in common',
    );
  });

  test('counts right answers', () => {
    const { right } = compareChats(
      chats(() => 2, { problems: ['the answer lacks /67/'] }),
      chats(() => 2),
    );

    expect(right).toMatchObject({ before: 0, after: 1, change: 1, noise: false });
  });
});
