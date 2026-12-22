import { TICKET_STATUS_LABELS } from '@visor/shared/chats/ticket';
import type { TicketStatus } from '@visor/shared/chats/ticket';
import { AlertCircle, Check, MessageCircleQuestion, ShieldCheck, Square } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const TICKET_STATUS = {
  running: { label: TICKET_STATUS_LABELS.running },
  waiting: { label: TICKET_STATUS_LABELS.waiting, icon: MessageCircleQuestion },
  approval: { label: TICKET_STATUS_LABELS.approval, icon: ShieldCheck },
  stopped: { label: TICKET_STATUS_LABELS.stopped, icon: Square },
  blocked: { label: TICKET_STATUS_LABELS.blocked, icon: AlertCircle },
  completed: { label: TICKET_STATUS_LABELS.completed, icon: Check },
} satisfies Record<TicketStatus, { label: string; icon?: LucideIcon }>;
