import { RUNTIME_LABELS } from '@visor/shared/chats/ticket';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { Container, FolderGit2, Laptop, Server } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type RuntimeOption = { label: string; description: string; icon: LucideIcon };

export const RUNTIMES: Record<WorkspaceRuntime, RuntimeOption> = {
  host: { label: RUNTIME_LABELS.host, description: 'Runs on this Mac', icon: Laptop },
  container: {
    label: RUNTIME_LABELS.container,
    description: 'Its own Docker stack and database',
    icon: Container,
  },
  vm: { label: RUNTIME_LABELS.vm, description: 'A Linux VM with its own packages', icon: Server },
};

export const START_RUNTIMES = {
  project: {
    label: 'Project default',
    description: "Where the project's own chats run",
    icon: FolderGit2,
  },
  ...RUNTIMES,
};

export type StartRuntime = keyof typeof START_RUNTIMES;
