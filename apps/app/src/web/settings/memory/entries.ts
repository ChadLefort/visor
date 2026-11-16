import { isFlagged, joinEntries, MAX_MEMORY_ENTRY, type MemoryEntry } from '@visor/shared/memory';

/** Flagged entries first, then the rest, each in the order the memory keeps them. */
export const orderedEntries = (entries: readonly MemoryEntry[], flaggedOnly = false) => {
  const flagged = entries.filter((entry) => isFlagged(entry));

  return flaggedOnly ? flagged : [...flagged, ...entries.filter((entry) => !isFlagged(entry))];
};

/** An entry as its memory keeps it: trimmed, with no blank line inside to split it in two. */
export const cleanEntry = (text: string) => text.trim().replace(/\n\s*\n/g, '\n');

/** How long the memory would be with `next` for its entries, against its limit. */
export const usedBy = (next: readonly string[]) => joinEntries([...next]).length;

/** Why an entry can't be saved as it stands, or nothing when it can. */
export const entryProblem = (text: string, next: readonly string[], limit: number) => {
  const entry = cleanEntry(text);

  if (!entry) return 'Write the entry first.';

  if (entry.length > MAX_MEMORY_ENTRY)
    return `An entry holds up to ${MAX_MEMORY_ENTRY.toLocaleString()} characters.`;

  const used = usedBy(next);

  if (used > limit)
    return `That makes ${used.toLocaleString()} of ${limit.toLocaleString()} characters. Shorten it, or remove another entry first.`;

  return undefined;
};
