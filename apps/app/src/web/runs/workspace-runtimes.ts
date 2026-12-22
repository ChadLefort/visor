import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { START_RUNTIME_WORDS } from '@visor/shared/chats/workspace-runtimes';
import type { RuntimeWords } from '@visor/shared/chats/workspace-runtimes';
import { Container, FolderGit2, Laptop, Server } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type RuntimeOption = RuntimeWords & { icon: LucideIcon };

export const RUNTIMES: Record<WorkspaceRuntime, RuntimeOption> = {
  host: { ...START_RUNTIME_WORDS.host, icon: Laptop },
  container: { ...START_RUNTIME_WORDS.container, icon: Container },
  vm: { ...START_RUNTIME_WORDS.vm, icon: Server },
};

export const START_RUNTIMES = {
  project: { ...START_RUNTIME_WORDS.project, icon: FolderGit2 },
  ...RUNTIMES,
};
