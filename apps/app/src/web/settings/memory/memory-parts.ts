import type { MemorySummary } from '@visor/shared/memory';

// What Settings, Memory says and how its list is grouped, shared by the page and its bones.

export const MEMORY_INTRO =
  'Short notes Visor keeps between conversations, so a new one starts with what earlier ones learned.';

export const MEMORY_ABOUT =
  'Off, no conversation reads or saves memory and nothing is reviewed. The files stay on disk, and Persona still loads.';

export const REVIEW_TITLE = 'Review on a schedule';

export const REVIEW_ABOUT =
  "Checks each entry against its project's code, your instructions and the other entries, and flags what looks outdated. It never edits or removes an entry.";

export const MEMORY_GROUPS = [
  { id: 'bot', title: 'Bot, read by chats without a project', kinds: ['bot'] },
  {
    id: 'projects',
    title: 'Projects, read by project chats, tickets and Board tasks',
    kinds: ['projects', 'project'],
  },
] as const satisfies readonly { id: string; title: string; kinds: MemorySummary['kind'][] }[];

/** A memory's kind first, then the list's own order, as the groups show them. */
export const groupedMemories = (
  memories: readonly MemorySummary[],
  kinds: readonly MemorySummary['kind'][],
) => kinds.flatMap((kind) => memories.filter((memory) => memory.kind === kind));

/** Where each view keeps how tall its parts were, for its bones next time. */
export const shapeOf = (open: boolean) => (open ? 'settings:memory:open' : 'settings:memory');
