import type { TicketStatus } from '@visor/shared/chats/ticket';
import {
  AlertCircle,
  Check,
  LoaderCircle,
  MessageCircleQuestion,
  ShieldCheck,
  Square,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const TICKET_STATUS = {
  running: { label: 'Running', icon: LoaderCircle },
  waiting: { label: 'Waiting for you', icon: MessageCircleQuestion },
  approval: { label: 'Needs approval', icon: ShieldCheck },
  stopped: { label: 'Stopped', icon: Square },
  blocked: { label: 'Blocked', icon: AlertCircle },
  completed: { label: 'Completed', icon: Check },
} satisfies Record<TicketStatus, { label: string; icon: LucideIcon }>;
