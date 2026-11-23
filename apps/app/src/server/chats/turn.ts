import type { Message, Ticket } from '@visor/shared/types';

/** A chat's status and messages, and whether its last response failed, as for a provider error. */
export type ChatTurn = { status: Ticket['status']; messages: Message[]; failed?: true };

// The transcript is the latest page of entries, so an anchor can scroll out of a long turn.
export const turnMessages = ({ messages }: ChatTurn, after?: string) => {
  const index = after ? messages.findIndex((message) => message.id === after) : -1;

  return index === -1 ? messages : messages.slice(index + 1);
};

/** The turn started after `after` and the agent is done with it. */
export const turnFinished = (turn: ChatTurn, after?: string) =>
  turn.status !== 'running' && turn.messages.length > 0 && turn.messages.at(-1)?.id !== after;
