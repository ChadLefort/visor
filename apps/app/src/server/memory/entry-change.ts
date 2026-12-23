import { joinEntries } from '@visor/shared/agents/memory';
import type { MemoryEntryChange } from '@visor/shared/agents/memory';

export type EntryChange = Pick<MemoryEntryChange, 'entry' | 'text'>;

export const holdsEntry = (entries: readonly string[], entry: string) =>
  entries.includes(joinEntries([entry]));

export const withChange = (entries: string[], { entry, text }: EntryChange) => {
  const next = text === undefined ? undefined : joinEntries([text]);
  const at = entry === undefined ? -1 : entries.indexOf(joinEntries([entry]));

  if (at === -1) return next && !entries.includes(next) ? [...entries, next] : entries;

  return next && !entries.some((other, index) => other === next && index !== at)
    ? entries.with(at, next)
    : entries.toSpliced(at, 1);
};
