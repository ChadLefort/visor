import { ALL_PROJECTS_MEMORY } from '@visor/shared/agents/memory';
import type { MemorySummary } from '@visor/shared/agents/memory';
import type { Project } from '@visor/shared/projects/projects';

export type NamedMemory = Pick<MemorySummary, 'id' | 'kind' | 'name'>;

const SHARED: NamedMemory[] = [
  { id: 'user', kind: 'bot', name: 'About you' },
  { id: 'memory', kind: 'bot', name: 'Bot notes' },
  { id: ALL_PROJECTS_MEMORY, kind: 'projects', name: 'All projects' },
];

export const memoriesOf = (projects: readonly Pick<Project, 'path' | 'name'>[]): NamedMemory[] => [
  ...SHARED,
  ...projects.map(({ path, name }) => ({ id: path, kind: 'project' as const, name })),
];
