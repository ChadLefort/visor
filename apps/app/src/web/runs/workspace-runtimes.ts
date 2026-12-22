import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { Container, FolderGit2, Laptop, Server } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type RuntimeOption = { label: string; description: string; icon: LucideIcon };

export const RUNTIMES: Record<WorkspaceRuntime, RuntimeOption> = {
  host: { label: 'Host', description: 'Runs on this Mac', icon: Laptop },
  container: {
    label: 'Dev container',
    description: 'Its own Docker stack and database',
    icon: Container,
  },
  vm: { label: 'VM', description: 'A Linux VM with its own packages', icon: Server },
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

export const runtimeLabel = (runtime: WorkspaceRuntime = 'host') => RUNTIMES[runtime].label;
