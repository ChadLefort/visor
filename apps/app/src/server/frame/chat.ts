import type { Dashboard } from '@visor/shared/dashboard';
import { FRAME_LIMITS, type FrameChat } from '@visor/shared/frame';
import type { LinkMember } from '@visor/shared/link';
import type { Message, Ticket } from '@visor/shared/types';

import { clip } from '@/server/chats/text';
import { redactSecrets } from '@/server/logging/redaction';

import { badgeOf } from './badge';
import { frameChat } from './today';

// The link the app puts under a report, to the chat on its instance, which the frame can't open.
const OPEN_LINK = /\s*\[Open it on [^\]\n]*\]\(([^)\s]+)\)\s*$/;

// A linked instance's report on a chat this one handed it; a subagent's report has no instance.
const isReport = (message: Message): message is Message & { instance: string } =>
  message.role === 'user' && message.source === 'agent' && message.instance !== undefined;

// What the owner said, Visor answered and linked instances reported, without tools, shell
// commands, stage instructions, subagents' reports or failures.
const said = (message: Message) =>
  (isReport(message) ||
    ((message.role === 'user' || message.role === 'assistant') && !message.source)) &&
  !message.toolName &&
  !message.shell &&
  !message.error;

const withoutOpenLink = (text: string, instance: string) => {
  const link = OPEN_LINK.exec(text);

  return link?.[1]?.startsWith(`${instance}/chat/`) ? text.slice(0, link.index) : text;
};

const shown = (text: string) => clip(redactSecrets(text).trim(), FRAME_LIMITS.chatText);

const frameMessage = (message: Message, members: readonly LinkMember[]) => {
  const id = clip(message.id, 200);

  if (!isReport(message))
    return {
      id,
      from: message.role === 'user' ? ('owner' as const) : ('visor' as const),
      text: shown(message.text),
    };

  return {
    id,
    from: 'visor' as const,
    text: shown(withoutOpenLink(message.text, message.instance)),
    instance: badgeOf(message.instance, message.agent, members),
  };
};

/**
 * A chat's latest messages for the frame's read-only view, as their markdown, code blocks included,
 * with anything that looks like a secret masked. A linked instance's report comes under that
 * instance's badge, from `members`, without its link.
 */
export const frameChatView = (
  ticket: Ticket,
  messages: readonly Message[],
  members: readonly LinkMember[] = [],
): FrameChat => ({
  title: clip(ticket.summary, FRAME_LIMITS.title),
  running: ticket.status === 'running',
  messages: messages
    .filter(said)
    .map((message) => frameMessage(message, members))
    .filter((message) => message.text !== '')
    .slice(-FRAME_LIMITS.chatMessages),
});

/** A chat Today lists, as the frame shows it, or undefined for one the frame may not show. */
export const readFrameChat = async (
  {
    dashboard,
    messages,
    instances,
  }: {
    dashboard: () => Promise<Dashboard>;
    messages: (key: string) => Promise<readonly Message[]>;
    /** The other linked instances, whose badges their reports show. */
    instances?: () => readonly LinkMember[];
  },
  now: number,
  key: string,
) => {
  const ticket = frameChat(await dashboard(), now, key);

  return ticket && frameChatView(ticket, await messages(key), instances?.() ?? []);
};
