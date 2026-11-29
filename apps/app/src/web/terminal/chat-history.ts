import { TERMINAL_CHAT_LIMITS, type TerminalChatSnapshot } from '@visor/shared/terminal-chat';
import { useState } from 'react';

type ChatHistory = Pick<TerminalChatSnapshot, 'sessionId' | 'agentId' | 'messages'>;

/**
 * Joins a snapshot's window onto what the chat shows. The server sends only the latest messages,
 * so each new one pushes the oldest out of its window; those stay shown, up to `max`, until the
 * agent's session or the subagent shown changes, or a window no longer meets them.
 */
export const joinChatHistory = (
  shown: ChatHistory,
  next: ChatHistory,
  max: number,
): ChatHistory => {
  const first = next.messages[0];

  const start =
    first && shown.sessionId === next.sessionId && shown.agentId === next.agentId
      ? shown.messages.findIndex((message) => message.id === first.id)
      : -1;

  if (start <= 0) return next;

  return {
    sessionId: next.sessionId,
    agentId: next.agentId,
    messages: [...shown.messages.slice(0, start), ...next.messages].slice(-max),
  };
};

export const earlierChatLimit = (
  limit: number,
  shown: number,
  { step, max }: { step: number; max: number },
) => (shown < max ? Math.min(Math.max(limit, shown) + step, max) : undefined);

type Kept = { from?: TerminalChatSnapshot; shown?: ChatHistory };

export const useChatHistory = (snapshot: TerminalChatSnapshot | undefined) => {
  const [kept, setKept] = useState<Kept>({});

  if (kept.from !== snapshot)
    setKept({
      from: snapshot,
      shown:
        snapshot && kept.shown
          ? joinChatHistory(kept.shown, snapshot, TERMINAL_CHAT_LIMITS.max)
          : snapshot,
    });

  return snapshot && kept.shown ? { ...snapshot, messages: kept.shown.messages } : snapshot;
};
