import { skipToken, useQuery } from '@tanstack/react-query';
import {
  TERMINAL_CHAT_EVENTS,
  type TerminalChatSnapshot,
  TerminalChatSnapshotSchema,
} from '@visor/shared/terminal-chat';

import { useEventStream } from '@/web/data/event-stream';

import { type ActiveTerminalChatHarness, terminalChatEventsUrl, terminalChatStatus } from './api';

const HARNESS_POLL_MS = 4000;

export const terminalChatStatusKey = (terminalId: string) =>
  ['terminal-chat', 'status', terminalId] as const;

export const useTerminalChatHarness = (
  terminalId: string,
  active: boolean,
): ActiveTerminalChatHarness | null => {
  const { data } = useQuery({
    queryKey: terminalChatStatusKey(terminalId),
    queryFn: () => terminalChatStatus(terminalId),
    enabled: active,
    refetchInterval: active ? HARNESS_POLL_MS : false,
    retry: false,
    staleTime: 2000,
  });

  return data && data.harness !== null ? data : null;
};

/** Each stream's snapshots, which only its events write. */
const chatSnapshotKey = (terminalId: string, url: string) => [
  'terminal-chat',
  'snapshot',
  terminalId,
  url,
];

export const useTerminalChatStream = (terminalId: string, sessionId?: string, limit?: number) => {
  const url = terminalChatEventsUrl(terminalId, { sessionId, limit });

  const key = chatSnapshotKey(terminalId, url);

  useEventStream(url, TERMINAL_CHAT_EVENTS.snapshot, key, TerminalChatSnapshotSchema);

  // Another session or a longer page of the same terminal stays shown until its own stream answers.
  const { data, isPlaceholderData } = useQuery<TerminalChatSnapshot>({
    queryKey: key,
    queryFn: skipToken,
    staleTime: Infinity,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === terminalId ? previous : undefined,
  });

  return { snapshot: data, syncing: isPlaceholderData };
};
