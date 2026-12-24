import { objectKeys } from '../object-keys';
import { RUNTIME_LABELS } from './ticket';
import type { WorkspaceRuntime } from './ticket';

export type RuntimeWords = { label: string; description: string };

type StartRuntimeWords = RuntimeWords & {
  /** Offered only where devvm is installed. */
  needsVm?: true;
};

export const START_RUNTIME_WORDS = {
  project: { label: 'Project default', description: "Where the project's own chats run" },
  host: { label: RUNTIME_LABELS.host, description: 'Runs beside your own files' },
  vm: {
    label: RUNTIME_LABELS.vm,
    description: 'A Linux VM with its own packages',
    needsVm: true,
  },
} as const satisfies Record<WorkspaceRuntime | 'project', StartRuntimeWords>;

export type StartRuntime = keyof typeof START_RUNTIME_WORDS;

/** The runtimes to offer, given whether VMs can run here, or undefined while that isn't known. */
export const offeredRuntimes = (vm: boolean | undefined): StartRuntime[] =>
  objectKeys(START_RUNTIME_WORDS).filter(
    (id) => vm !== false || !('needsVm' in START_RUNTIME_WORDS[id]),
  );
