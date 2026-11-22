import { conversationFolder } from './code/file-mentions';
import type { ConversationSnapshot } from './conversation';
import { type Message, TICKET_KINDS } from './types';

const RECENT = 12;
const MESSAGE_LIMIT = 2_000;
// Well inside a message's limit, with room for the lines around it.
const RECENT_LIMIT = 12_000;

const spoken = ({ role, shell, source, text }: Message) =>
  (role === 'user' || role === 'assistant') && !shell && source !== 'workflow' && text.trim();

const line = ({ role, text }: Message) => {
  const said = text.trim();

  return `${role === 'user' ? 'Owner' : 'Visor'}: ${said.length > MESSAGE_LIMIT ? `${said.slice(0, MESSAGE_LIMIT)}…` : said}`;
};

const recentLines = (messages: Message[]) => {
  const lines: string[] = [];
  let length = 0;

  for (const message of messages.filter(spoken).slice(-RECENT).toReversed()) {
    const next = line(message);

    if (length + next.length > RECENT_LIMIT) break;

    lines.unshift(next);
    length += next.length;
  }

  return lines;
};

/** The background a side chat starts with: the conversation it was asked from and its latest messages. */
export const sideChatContext = ({
  ticket,
  messages,
}: Pick<ConversationSnapshot, 'ticket' | 'messages'>) => {
  const folder = conversationFolder(ticket);
  const recent = recentLines(messages);
  const path = TICKET_KINDS[ticket.kind].route.replace('$key', ticket.key);

  return [
    `The owner asked this in passing from the conversation "${ticket.summary}" (${ticket.key}, ${path}). That conversation keeps going on its own and doesn't see this chat, so answer here.`,
    folder ? `It works in ${folder}.` : '',
    recent.length ? `Its latest messages, oldest first:\n\n${recent.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
};
