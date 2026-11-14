import type { Dashboard } from '@visor/shared/dashboard';
import { FRAME_LIMITS, type FrameChat } from '@visor/shared/frame';
import type { Message, Ticket } from '@visor/shared/types';

import { clip } from '@/server/chats/text';
import { redactSecrets } from '@/server/logging/redaction';

import { frameChat } from './today';

const CODE_BLOCK = /```[\s\S]*?(?:```|$)/g;

// What the owner said and Visor answered, without tools, shell commands, stage instructions,
// subagents' reports or failures.
const said = (message: Message) =>
  (message.role === 'user' || message.role === 'assistant') &&
  !message.source &&
  !message.toolName &&
  !message.shell &&
  !message.error &&
  message.text.trim() !== '';

/**
 * A chat's latest messages for the frame's read-only view, as their markdown: code blocks, where
 * file contents would show, are left out, and anything that looks like a secret is masked.
 */
export const frameChatView = (ticket: Ticket, messages: readonly Message[]): FrameChat => ({
  title: clip(ticket.summary, FRAME_LIMITS.title),
  running: ticket.status === 'running',
  messages: messages
    .filter(said)
    .slice(-FRAME_LIMITS.chatMessages)
    .map((message) => ({
      id: clip(message.id, 200),
      from: message.role === 'user' ? 'owner' : 'visor',
      text: clip(
        redactSecrets(message.text.replace(CODE_BLOCK, '(code left out)')).trim(),
        FRAME_LIMITS.chatText,
      ),
    })),
});

/** A chat Today lists, as the frame shows it, or undefined for one the frame may not show. */
export const readFrameChat = async (
  {
    dashboard,
    messages,
  }: {
    dashboard: () => Promise<Dashboard>;
    messages: (key: string) => Promise<readonly Message[]>;
  },
  now: number,
  key: string,
) => {
  const ticket = frameChat(await dashboard(), now, key);

  return ticket && frameChatView(ticket, await messages(key));
};
