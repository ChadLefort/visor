import { skipToken, useQuery } from '@tanstack/react-query';
import {
  TERMINAL_CHAT_EVENTS,
  type TerminalChatSnapshot,
  TerminalChatSnapshotSchema,
  type TerminalHarnessEvent,
  TerminalHarnessEventSchema,
} from '@visor/shared/terminal-chat';
import { SSE_EVENTS } from '@visor/shared/transport';

import { type StreamEntries, useEventStream } from '~/web/data/event-stream';

import {
  type ActiveTerminalChatHarness,
  terminalChatEventsUrl,
  type TerminalChatStreamOptions,
} from './api';

/** Each shell's harness, which the app's `/api/events` stream keeps for every open shell. */
export const TERMINAL_HARNESSES: StreamEntries<TerminalHarnessEvent> = {
  event: SSE_EVENTS.terminalHarness,
  schema: TerminalHarnessEventSchema,
  family: ['terminal-chat', 'harness'],
  key: ({ terminalId }) => terminalId,
};

export const terminalHarnessKey = (terminalId: string) => [
  ...TERMINAL_HARNESSES.family,
  terminalId,
];

/** The agent a shell runs, if the chat view can follow it; the server says when it changes. */
export const useTerminalChatHarness = (terminalId: string): ActiveTerminalChatHarness | null => {
  const { data } = useQuery<TerminalHarnessEvent>({
    queryKey: terminalHarnessKey(terminalId),
    queryFn: skipToken,
    staleTime: Infinity,
  });

  const status = data?.status;

  return status && status.harness !== null ? status : null;
};

/** Each stream's snapshots, which only its events write. */
const chatSnapshotKey = (terminalId: string, url: string) => [
  'terminal-chat',
  'snapshot',
  terminalId,
  url,
];

export const useTerminalChatStream = (terminalId: string, options: TerminalChatStreamOptions) => {
  const url = terminalChatEventsUrl(terminalId, options);

  const key = chatSnapshotKey(terminalId, url);

  useEventStream(url, TERMINAL_CHAT_EVENTS.snapshot, key, TerminalChatSnapshotSchema);

  // Another session, agent or longer page of the same terminal stays shown until its stream answers.
  const { data, isPlaceholderData } = useQuery<TerminalChatSnapshot>({
    queryKey: key,
    queryFn: skipToken,
    staleTime: Infinity,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === terminalId ? previous : undefined,
  });

  return { snapshot: data, syncing: isPlaceholderData };
};
