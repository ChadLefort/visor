import { fitsBudget, joinEntries } from '@visor/shared/agents/memory';

export const cleanEntry = (text: string) => text.trim().replaceAll(/\n\s*\n/g, '\n');

export const usedBy = (next: readonly string[]) => joinEntries([...next]).length;

type Budget = { current: readonly string[]; limit: number; entryLimit: number };

export const entryProblem = (
  text: string,
  next: readonly string[],
  { current, limit, entryLimit }: Budget,
) => {
  const entry = cleanEntry(text);

  if (!entry) return 'Write the entry first.';

  if (entry.length > entryLimit) {
    return `An entry holds up to ${entryLimit.toLocaleString()} characters.`;
  }

  const used = usedBy(next);

  if (!fitsBudget({ next: used, current: usedBy(current), limit })) {
    return `That makes ${used.toLocaleString()} of ${limit.toLocaleString()} characters. Shorten it, or remove another entry first.`;
  }

  return undefined;
};
