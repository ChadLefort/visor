import type { FramePhotos } from '@visor/shared/frame/frame';
import { shuffleRound } from '@visor/shared/frame/frame-shuffle';

export type PhotoOrder = FramePhotos['order'];

export const createSequence = (
  count: number,
  order: PhotoOrder,
  random: () => number = Math.random,
) => {
  let cursor = 0;
  let deck: number[] = [];
  let upcoming: number | undefined;
  let last: number | undefined;

  const draw = () => {
    if (order === 'album') {
      const index = cursor;

      cursor = (cursor + 1) % count;

      return index;
    }

    if (!deck.length) deck = shuffleRound(count, random, last);

    return deck.shift() ?? 0;
  };

  return {
    peek: () => {
      upcoming ??= draw();

      return upcoming;
    },
    take: () => {
      const index = upcoming ?? draw();

      upcoming = undefined;
      last = index;

      return index;
    },
  };
};

export type Sequence = ReturnType<typeof createSequence>;
