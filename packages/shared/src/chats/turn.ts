import type { Ticket } from './ticket';
import type { Message } from './transcript';

type Turn = { status: Ticket['status']; messages: Message[] };

// oxlint-disable-next-line visor/comments -- a snapshot carries only the newest messages
// The transcript is the latest page of entries, so an anchor can scroll out of a long turn.
export const turnMessages = ({ messages }: Pick<Turn, 'messages'>, after?: string) => {
  const index = after ? messages.findIndex((message) => message.id === after) : -1;

  return index === -1 ? messages : messages.slice(index + 1);
};

export const turnFinished = (turn: Turn, after?: string) =>
  turn.status !== 'running' && turn.messages.length > 0 && turn.messages.at(-1)?.id !== after;

export const lastReply = (messages: readonly Message[]) =>
  messages.findLast(
    (message) => message.role === 'assistant' && !message.toolName && message.text.trim(),
  );

export const lastAssistantText = (messages: readonly Message[]) => lastReply(messages)?.text.trim();
