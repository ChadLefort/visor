import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { START_RUNTIME_WORDS } from '@visor/shared/chats/workspace-runtimes';
import type { RuntimeWords } from '@visor/shared/chats/workspace-runtimes';
import { Laptop, Server } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type RuntimeOption = RuntimeWords & { icon: LucideIcon };

export const RUNTIMES: Record<WorkspaceRuntime, RuntimeOption> = {
  host: { ...START_RUNTIME_WORDS.host, icon: Laptop },
  vm: { ...START_RUNTIME_WORDS.vm, icon: Server },
};
