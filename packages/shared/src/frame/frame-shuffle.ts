// oxlint-disable-next-line visor/comments -- Android deals rounds in another language
/**
 * Every photo once in shuffled order, never opening on `last`, the photo just shown. Android's
 * PhotoOrder deals the same round from the same draws.
 */
export const shuffleRound = (count: number, random: () => number, last?: number) => {
  const round = Array.from({ length: count }, (_, index) => index);

  for (let index = count - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    const held = round[index] ?? 0;

    round[index] = round[other] ?? 0;
    round[other] = held;
  }

  if (count > 1 && round[0] === last) round.push(round.shift() ?? 0);

  return round;
};

export const FRAME_SHUFFLE_CASES: readonly {
  name: string;
  count: number;
  draws: number[];
  last?: number;
  round: number[];
}[] = [
  { name: 'five photos', count: 5, draws: [0.1, 0.7, 0.3, 0.9], round: [3, 1, 4, 2, 0] },
  { name: 'four photos', count: 4, draws: [0.9, 0.5, 0.2], round: [2, 0, 1, 3] },
  {
    name: 'a round that would open on the photo just shown puts it last',
    count: 4,
    draws: [0.9, 0.5, 0.2],
    last: 2,
    round: [0, 1, 3, 2],
  },
  { name: 'one photo repeats', count: 1, draws: [], last: 0, round: [0] },
];
