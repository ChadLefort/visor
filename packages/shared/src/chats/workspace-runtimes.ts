import { RUNTIME_LABELS } from './ticket';
import type { WorkspaceRuntime } from './ticket';

export type RuntimeWords = { label: string; description: string };

export const START_RUNTIME_WORDS = {
  project: { label: 'Project default', description: "Where the project's own chats run" },
  host: { label: RUNTIME_LABELS.host, description: 'Runs beside your own files' },
  container: { label: RUNTIME_LABELS.container, description: 'Its own Docker stack and database' },
  vm: { label: RUNTIME_LABELS.vm, description: 'A Linux VM with its own packages' },
} satisfies Record<WorkspaceRuntime | 'project', RuntimeWords>;

export type StartRuntime = keyof typeof START_RUNTIME_WORDS;
