import type { MemorySummary } from '@visor/shared/agents/memory';

export const groupedMemories = (
  memories: readonly MemorySummary[],
  kinds: readonly MemorySummary['kind'][],
) => kinds.flatMap((kind) => memories.filter((memory) => memory.kind === kind));

export const shapeOf = (open: boolean) => (open ? 'settings:memory:open' : 'settings:memory');
