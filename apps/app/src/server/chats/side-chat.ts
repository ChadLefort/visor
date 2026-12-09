import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { isChat } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { conversationPage } from '@visor/shared/navigation/web-shell';

const RECENT = 12;
const MESSAGE_LIMIT = 2000;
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

export const sideChatContext = ({
  ticket,
  messages,
}: Pick<ConversationSnapshot, 'ticket' | 'messages'>) => {
  const directory = conversationDirectory(ticket);
  const recent = recentLines(messages);
  const path = conversationPage(isChat(ticket) ? 'chat' : 'conversation', ticket.key);

  return [
    `The owner asked this in passing from the conversation "${ticket.summary}" (${ticket.key}, ${path}). That conversation keeps going on its own and doesn't see this chat, so answer here.`,
    directory ? `It works in ${directory}.` : '',
    recent.length ? `Its latest messages, oldest first:\n\n${recent.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
};
