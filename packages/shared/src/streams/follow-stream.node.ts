import { setTimeout as delay } from 'node:timers/promises';

import { readEventStream } from './read-event-stream';
import { backoffDelay, SSE_EVENTS, SSE_STALE_MS } from './transport';

export type StreamHandlers = {
  headers?: Record<string, string>;
  onOpen?: () => void;
  onEvent: (event: string, value: unknown) => boolean;
  onDrop: (error?: unknown, first?: boolean) => void;
};

type Connection = { signal: AbortSignal; heard: () => void; delivered: () => void };

const readConnection = async (
  response: Response,
  { onOpen, onEvent }: StreamHandlers,
  { signal, heard, delivered }: Connection,
) => {
  if (!response.body) return;

  let usable = true;

  onOpen?.();

  await readEventStream(response.body, {
    signal,
    active: () => usable && !signal.aborted,
    event: (event, data) => {
      heard();

      if (event === SSE_EVENTS.ping || !usable) return;

      usable = event !== SSE_EVENTS.error && onEvent(event, JSON.parse(data));

      if (usable) delivered();
    },
  });
};

export const followStream = (
  open: (signal: AbortSignal) => Promise<Response>,
  handlers: StreamHandlers,
) => {
  const closing = new AbortController();

  const run = async () => {
    let failures = 0;
    let working = false;

    const drop = (error?: unknown) => {
      if (closing.signal.aborted) return;

      handlers.onDrop(error, working);
      working = false;
    };

    while (!closing.signal.aborted) {
      const silent = new AbortController();
      const signal = AbortSignal.any([closing.signal, silent.signal]);
      let stale: NodeJS.Timeout | undefined;

      try {
        const response = await open(signal);

        // oxlint-disable-next-line visor/comments -- sockets after the computer sleeps
        // A laptop that slept leaves a connection that looks open and says nothing.
        stale = setTimeout(() => silent.abort(), SSE_STALE_MS);
        await readConnection(response, handlers, {
          signal,
          heard: () => stale?.refresh(),
          delivered: () => {
            failures = 0;
            working = true;
          },
        });

        drop();
      } catch (error) {
        drop(error);
      } finally {
        clearTimeout(stale);
      }

      await delay(backoffDelay(failures++), undefined, { signal: closing.signal }).catch(() => {});
    }
  };

  void run();

  return () => closing.abort();
};
