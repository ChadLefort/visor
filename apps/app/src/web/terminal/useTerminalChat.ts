import { useQuery } from '@tanstack/react-query';
import {
  TERMINAL_CHAT_EVENTS,
  type TerminalChatSnapshot,
  TerminalChatSnapshotSchema,
} from '@visor/shared/terminal-chat';
import { useEffect, useState } from 'react';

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

type StreamState = {
  terminalId: string | null;
  url: string | null;
  snapshot?: TerminalChatSnapshot;
  error?: string;
  connected: boolean;
};

const parseSnapshotEvent = (event: Event) => {
  if (!(event instanceof MessageEvent) || typeof event.data !== 'string') return undefined;

  let value: unknown;

  try {
    value = JSON.parse(event.data);
  } catch {
    return { error: 'Received malformed chat update from server.' } as const;
  }

  const parsed = TerminalChatSnapshotSchema.safeParse(value);

  return parsed.success
    ? ({ snapshot: parsed.data } as const)
    : ({ error: 'Received unexpected chat update from server.' } as const);
};

const connectChatStream = (
  terminalId: string,
  url: string,
  update: (updater: (previous: StreamState) => StreamState) => void,
) => {
  const source = new EventSource(url, { withCredentials: true });

  const onOpen = () => {
    update((previous) => ({
      terminalId,
      url,
      snapshot: previous.terminalId === terminalId ? previous.snapshot : undefined,
      connected: true,
    }));
  };

  const onSnapshot = (event: Event) => {
    const result = parseSnapshotEvent(event);

    if (!result) return;

    if ('error' in result) {
      update((previous) => ({ ...previous, terminalId, url, error: result.error }));

      return;
    }

    update(() => ({ terminalId, url, snapshot: result.snapshot, connected: true }));
  };

  const onError = () => {
    update((previous) => ({
      ...previous,
      terminalId,
      url,
      connected: false,
      error:
        source.readyState === EventSource.CLOSED
          ? 'Disconnected from terminal chat stream.'
          : previous.error,
    }));
  };

  source.addEventListener('open', onOpen);
  source.addEventListener(TERMINAL_CHAT_EVENTS.snapshot, onSnapshot);
  source.addEventListener('error', onError);

  return () => {
    source.removeEventListener('open', onOpen);
    source.removeEventListener(TERMINAL_CHAT_EVENTS.snapshot, onSnapshot);
    source.removeEventListener('error', onError);
    source.close();
  };
};

export const useTerminalChatStream = (
  terminalId: string,
  open: boolean,
  sessionId?: string,
  limit?: number,
) => {
  const url = open ? terminalChatEventsUrl(terminalId, { sessionId, limit }) : null;

  const [state, setState] = useState<StreamState>({
    terminalId: null,
    url: null,
    connected: false,
  });

  useEffect(() => {
    if (!url) return;

    return connectChatStream(terminalId, url, setState);
  }, [terminalId, url]);

  return {
    snapshot: open && state.terminalId === terminalId ? state.snapshot : undefined,
    error: open && state.url === url ? state.error : undefined,
    connected: open && state.url === url && state.connected,
    syncing: open && Boolean(url) && state.url !== url,
  };
};
