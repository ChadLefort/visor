import { expect, it } from 'bun:test';

import { FRAME_SHUFFLE_CASES, shuffleRound } from './frame-shuffle';

it('deals a round of photos from its draws', () => {
  for (const { name, count, draws, last, round } of FRAME_SHUFFLE_CASES) {
    const next = draws.values();

    expect({ name, round: shuffleRound(count, () => next.next().value ?? 0, last) }).toEqual({
      name,
      round,
    });
  }
});
