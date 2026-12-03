import { isFlagged, joinEntries, MAX_MEMORY_ENTRY } from '@visor/shared/agents/memory';
import type { MemoryEntry } from '@visor/shared/agents/memory';

export const orderedEntries = (entries: readonly MemoryEntry[], flaggedOnly = false) => {
  const flagged = entries.filter((entry) => isFlagged(entry));

  return flaggedOnly ? flagged : [...flagged, ...entries.filter((entry) => !isFlagged(entry))];
};

export const cleanEntry = (text: string) => text.trim().replaceAll(/\n\s*\n/g, '\n');

export const usedBy = (next: readonly string[]) => joinEntries([...next]).length;

export const entryProblem = (text: string, next: readonly string[], limit: number) => {
  const entry = cleanEntry(text);

  if (!entry) return 'Write the entry first.';

  if (entry.length > MAX_MEMORY_ENTRY) {
    return `An entry holds up to ${MAX_MEMORY_ENTRY.toLocaleString()} characters.`;
  }

  const used = usedBy(next);

  if (used > limit) {
    return `That makes ${used.toLocaleString()} of ${limit.toLocaleString()} characters. Shorten it, or remove another entry first.`;
  }

  return undefined;
};
