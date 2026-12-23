export const quantile = (values: readonly number[], share: number) => {
  const sorted = values.toSorted((a, b) => a - b);
  const position = (sorted.length - 1) * share;
  const low = sorted[Math.floor(position)] ?? 0;
  const high = sorted[Math.ceil(position)] ?? low;

  return low + (high - low) * (position - Math.floor(position));
};

export const median = (values: readonly number[]) => quantile(values, 0.5);

export const mean = (values: readonly number[]) =>
  values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;

const ROUNDS = 4000;

const draws = () => {
  let state = 20_261_222;

  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;

    return Math.floor((state / 2 ** 32) * below);
  };
};

export const likelyRange = <T>(
  cases: readonly T[],
  figure: (drawn: readonly T[]) => number,
): readonly [number, number] => {
  const draw = draws();

  const figures = Array.from({ length: ROUNDS }, () =>
    figure(cases.flatMap(() => cases[draw(cases.length)] ?? [])),
  );

  return [quantile(figures, 0.025), quantile(figures, 0.975)];
};
