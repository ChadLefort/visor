import { ALL_PROJECTS_MEMORY, type MemorySummary } from '@visor/shared/memory';
import type { Project } from '@visor/shared/types';

/** A memory by id, with what it's called and whose it is. */
export type NamedMemory = Pick<MemorySummary, 'id' | 'kind' | 'name'>;

const SHARED: NamedMemory[] = [
  { id: 'user', kind: 'bot', name: 'About you' },
  { id: 'memory', kind: 'bot', name: 'Bot notes' },
  { id: ALL_PROJECTS_MEMORY, kind: 'projects', name: 'All projects' },
];

/** Every memory there is: the bot's two, the one every project reads, and each project's own. */
export const memoriesOf = (projects: readonly Pick<Project, 'path' | 'name'>[]): NamedMemory[] => [
  ...SHARED,
  ...projects.map(({ path, name }) => ({ id: path, kind: 'project' as const, name })),
];
