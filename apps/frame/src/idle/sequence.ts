import type { FramePhotos } from '@visor/shared/frame';

export type PhotoOrder = FramePhotos['order'];

/** Every index once in a random order, the Fisher-Yates way. */
const shuffled = (count: number, random: () => number) => {
  const deck = Array.from({ length: count }, (_, index) => index);

  for (let index = deck.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    const held = deck[index] ?? 0;

    deck[index] = deck[other] ?? 0;
    deck[other] = held;
  }

  return deck;
};

/**
 * Which photo comes next, in the owner's order: the album's own, every photo once shuffled and
 * reshuffled after the last, or any photo each time but never the one just shown. `peek` looks at
 * the next without taking it, for a portrait that may share the screen with it.
 */
export const createSequence = (
  count: number,
  order: PhotoOrder,
  random: () => number = Math.random,
  start = 0,
) => {
  let cursor = start % Math.max(count, 1);
  let deck: number[] = [];
  let upcoming: number | undefined;
  let last: number | undefined;

  const draw = () => {
    if (order === 'album') {
      const index = cursor;

      cursor = (cursor + 1) % count;

      return index;
    }

    if (order === 'shuffle') {
      if (!deck.length) {
        deck = shuffled(count, random);

        // A new round never opens with the photo that closed the last one.
        if (count > 1 && deck[0] === last) deck.push(deck.shift() ?? 0);
      }

      return deck.shift() ?? 0;
    }

    if (count < 2) return 0;

    // Any photo but the one before it: pick from the others.
    const pick = Math.floor(random() * (count - 1));

    return last !== undefined && pick >= last ? pick + 1 : pick;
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
