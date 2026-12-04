import { expect, it } from 'bun:test';

import { createSequence } from './sequence';

const take = (sequence: ReturnType<typeof createSequence>, count: number) =>
  Array.from({ length: count }, () => sequence.take());

it("keeps the album's own order, from where it starts", () => {
  expect(take(createSequence(4, 'album'), 6)).toEqual([0, 1, 2, 3, 0, 1]);
  expect(take(createSequence(4, 'album', Math.random, 2), 3)).toEqual([2, 3, 0]);
});

it('shuffles every photo once a round, and never opens a round with the last one', () => {
  for (let run = 0; run < 50; run++) {
    const sequence = createSequence(6, 'shuffle');
    const rounds = [take(sequence, 6), take(sequence, 6), take(sequence, 6)];

    for (const round of rounds) {
      expect([...round].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    }

    expect(rounds[1]?.[0]).not.toBe(rounds[0]?.[5]);
    expect(rounds[2]?.[0]).not.toBe(rounds[1]?.[5]);
  }

  expect(take(createSequence(1, 'shuffle'), 3)).toEqual([0, 0, 0]);
});

it('lets the next photo be looked at without taking it', () => {
  const sequence = createSequence(5, 'shuffle', () => 0.6);
  const next = sequence.peek();

  expect(sequence.peek()).toBe(next);
  expect(sequence.take()).toBe(next);
  expect(sequence.peek()).not.toBe(next);
});
