import { RUNTIME_LABELS } from './ticket';
import type { WorkspaceRuntime } from './ticket';

export type RuntimeWords = { label: string; description: string };

export const START_RUNTIME_WORDS = {
  host: { label: RUNTIME_LABELS.host, description: 'Runs beside your own files' },
  vm: { label: RUNTIME_LABELS.vm, description: 'A Linux VM with its own packages' },
} as const satisfies Record<WorkspaceRuntime, RuntimeWords>;
