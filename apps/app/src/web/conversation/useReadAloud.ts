import type { Message } from '@visor/shared/chats/transcript';
import { useState } from 'react';

// oxlint-disable-next-line visor/comments -- a cached snapshot can be older than the chat's latest reply
// Only a reply to a turn seen running here reads aloud, so a stale snapshot catching up stays quiet.
export const useReadAloud = (messages: readonly Message[], settled: boolean) => {
  const [opened] = useState(() => new Set(messages.map((message) => message.id)));
  const [sawTurn, setSawTurn] = useState(!settled);

  if (!settled && !sawTurn) setSawTurn(true);

  if (!settled || !sawTurn) return undefined;

  const last = messages.findLast(
    (message) =>
      message.role === 'assistant' &&
      message.source !== 'agent' &&
      message.text.trim() &&
      !message.error,
  );

  return last && !opened.has(last.id) ? last.id : undefined;
};
