export const counted = (count: number, word: string) =>
  `${count} ${count === 1 ? word : `${word}s`}`;
