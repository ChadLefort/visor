import type { EvalCase } from '../chats/case';

const fits = (name: string, pattern: string) =>
  pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern;

export const pickCases = (
  cases: readonly EvalCase[],
  { only, heldOut }: { only?: string; heldOut: boolean },
) => {
  const patterns = only?.split(',').map((pattern) => pattern.trim());

  const picked = cases.filter(
    (evalCase) =>
      Boolean(evalCase.heldOut) === heldOut &&
      (!patterns || patterns.some((pattern) => fits(evalCase.name, pattern))),
  );

  if (!picked.length) throw new Error('No case fits.');

  return picked;
};
