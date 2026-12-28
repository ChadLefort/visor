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

// The transcript is the latest page of entries, so an anchor can scroll out of a long turn.
export const turnMessages = ({ messages }: ChatTurn, after?: string) => {
  const index = after ? messages.findIndex((message) => message.id === after) : -1;

  return index === -1 ? messages : messages.slice(index + 1);
};

export const turnFinished = (turn: ChatTurn, after?: string) =>
  turn.status !== 'running' && turn.messages.length > 0 && turn.messages.at(-1)?.id !== after;
