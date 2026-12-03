import { skipToken, useQuery } from '@tanstack/react-query';
import {
  TERMINAL_CHAT_EVENTS,
  TerminalChatSnapshotSchema,
} from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';
import type { TerminalHarnessEvent } from '@visor/shared/terminal/terminal-harness';

import { useEventStream } from '~/web/data/event-stream';

import { terminalChatEventsUrl } from './api';
import type { ActiveTerminalChatHarness, TerminalChatStreamOptions } from './api';
import { terminalHarnessKey } from './harnesses';

export const useTerminalChatHarness = (terminalId: string): ActiveTerminalChatHarness | null => {
  const { data } = useQuery<TerminalHarnessEvent>({
    queryKey: terminalHarnessKey(terminalId),
    queryFn: skipToken,
    staleTime: Infinity,
  });

  const status = data?.status;

  return status && status.harness !== null ? status : null;
};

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

  const { data, isPlaceholderData } = useQuery<TerminalChatSnapshot>({
    queryKey: key,
    queryFn: skipToken,
    staleTime: Infinity,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === terminalId ? previous : undefined,
  });

  return { snapshot: data, syncing: isPlaceholderData };
};
