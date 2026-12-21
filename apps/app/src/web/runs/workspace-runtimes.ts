import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { Container, Laptop, Server } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const RUNTIMES: Record<
  WorkspaceRuntime,
  { label: string; description: string; icon: LucideIcon }
> = {
  host: { label: 'Host', description: 'Runs on this Mac', icon: Laptop },
  container: {
    label: 'Dev container',
    description: 'Its own Docker stack and database',
    icon: Container,
  },
  vm: { label: 'VM', description: 'A Linux VM with its own packages', icon: Server },
};

export const runtimeLabel = (runtime: WorkspaceRuntime = 'host') => RUNTIMES[runtime].label;
