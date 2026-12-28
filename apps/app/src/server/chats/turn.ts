import type { Ticket } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';

export type ChatTurn = {
  status: Ticket['status'];
  messages: Message[];
  failed?: true;
  failure?: string;
  waits?: string;
  mark?: string;
  note?: string;
  owes?: true;
  heard?: string[];
  asks?: string[];
};
