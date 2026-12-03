import type { MemorySummary } from '@visor/shared/agents/memory';

export const entryCount = (count: number) =>
  count ? `${count.toLocaleString()} ${count === 1 ? 'entry' : 'entries'}` : 'No entries';

export const flaggedCount = (memory: Pick<MemorySummary, 'entries'>) =>
  memory.entries.filter((entry) => entry.flagged).length;
