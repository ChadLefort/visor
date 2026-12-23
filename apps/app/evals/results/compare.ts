import type { ChatResult } from './record';
import { likelyRange, mean, median, quantile } from './stats';

export const MEASURES: Record<string, (chat: ChatResult) => number> = {
  'round trips': ({ replies }) => replies,
  'input tokens': ({ usage }) => usage.input,
  'cache read': ({ usage }) => usage.cacheRead,
  'cache write': ({ usage }) => usage.cacheWrite,
  'output tokens': ({ usage }) => usage.output,
  'list price': ({ cost }) => cost,
  seconds: ({ seconds }) => seconds,
};

const isRight = ({ problems }: ChatResult) => (problems.length ? 0 : 1);

type Pair = { before: readonly ChatResult[]; after: readonly ChatResult[] };

const pairCases = (before: readonly ChatResult[], after: readonly ChatResult[]): Pair[] =>
  [...new Set(before.map(({ name }) => name))]
    .map((name) => ({
      before: before.filter((chat) => chat.name === name),
      after: after.filter((chat) => chat.name === name),
    }))
    .filter((pair) => pair.after.length);

const spread = (values: readonly number[]) => ({
  median: median(values),
  low: quantile(values, 0.25),
  high: quantile(values, 0.75),
});

const averages = (pairs: readonly Pair[], value: (chat: ChatResult) => number) =>
  pairs.map(({ before, after }) => ({
    before: mean(before.map(value)),
    after: mean(after.map(value)),
  }));

type Averages = ReturnType<typeof averages>[number];

const relative = (cases: readonly Averages[]) => {
  const before = mean(cases.map((each) => each.before));

  return before ? mean(cases.map((each) => each.after)) / before - 1 : 0;
};

const difference = (cases: readonly Averages[]) =>
  mean(cases.map((each) => each.after - each.before));

const changeOf = (cases: readonly Averages[], figure: typeof relative) => {
  const range = likelyRange(cases, figure);

  return { change: figure(cases), range, noise: range[0] <= 0 && range[1] >= 0 };
};

export const compareChats = (before: readonly ChatResult[], after: readonly ChatResult[]) => {
  const pairs = pairCases(before, after);

  if (!pairs.length) throw new Error('The two sides have no case in common.');

  return {
    cases: pairs.length,
    right: {
      before: mean(pairs.flatMap((pair) => pair.before.map(isRight))),
      after: mean(pairs.flatMap((pair) => pair.after.map(isRight))),
      ...changeOf(averages(pairs, isRight), difference),
    },
    measures: Object.entries(MEASURES).map(([name, value]) => ({
      name,
      before: spread(pairs.flatMap((pair) => pair.before.map(value))),
      after: spread(pairs.flatMap((pair) => pair.after.map(value))),
      ...changeOf(averages(pairs, value), relative),
    })),
  };
};

export type Comparison = ReturnType<typeof compareChats>;
