import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { heldSnapshot } from '@visor/shared/streams/held-snapshot';
import type { SnapshotPatch } from '@visor/shared/streams/held-snapshot';
import { backoffDelay, SSE_EVENTS, SSE_STALE_MS } from '@visor/shared/streams/transport';
import { openEventSource } from '@visor/ui/streams/event-source';
import { useEffect, useId, useState } from 'react';
import * as z from 'zod/mini';

import { reportStream } from '~/web/data/connection-health';
import {
  clearLivePartial,
  hasLivePartialListener,
  partialChannelKey,
  publishLivePartial,
} from '~/web/data/live-partial';
import { SESSION_KEY } from '~/web/data/query-keys';

type EventStreamState = {
  path: string | null;
  status: 'connecting' | 'connected' | 'reconnecting';
};

type EventStreamOptions<T> = {
  path: string;
  event: string;
  /**
   * For an object value, the list a `patch` event appends to; its other keys replace or remove the
   * value's own.
   */
  split?: string;
  key: readonly unknown[];
  schema: z.core.$ZodType<T>;
  client: QueryClient;
  setState: (state: EventStreamState) => void;
  notices?: readonly StreamNotice[];
  entries?: StreamEntries<unknown>;
};

type StreamNotice = { event: string; key: readonly unknown[] };

/**
 * An event that sets one query of a family the stream owns, the one `key` names from its value.
 * Each connection sends them all again, so opening clears what the last one left.
 */
export type StreamEntries<T> = {
  event: string;
  schema: z.core.$ZodType<T>;
  family: readonly string[];
  // A method, so entries of any value type can stand for entries of unknown values.
  key(value: T): string;
};

const streaming = new Set<string>();

const streamed = (query: { queryKey: readonly unknown[] }) =>
  streaming.has(JSON.stringify(query.queryKey));

export const refetchUnlessStreamed = async (client: QueryClient, queryKey: readonly unknown[]) => {
  if (streamed({ queryKey })) return;

  await client.invalidateQueries({ queryKey });
};

export const fallbackPolling = {
  refetchInterval: (query: { queryKey: readonly unknown[] }) => (streamed(query) ? false : 30_000),
  refetchOnWindowFocus: (query: { queryKey: readonly unknown[] }) => !streamed(query),
};

type Show = (value: unknown) => boolean;

type Publish = (value: unknown) => void;

// A fetch started before an event must not overwrite the newer value, and of two events in quick
// succession the later one stays.
const publishing = <T>(
  { path, key, client, setState }: EventStreamOptions<T>,
  closed: () => boolean,
): Publish => {
  let latest: unknown;

  return (value) => {
    latest = value;

    if (client.isFetching({ queryKey: key }) === 0) {
      if (!closed()) client.setQueryData(key, latest);
    } else {
      void client.cancelQueries({ queryKey: key }).then(() => {
        if (!closed()) client.setQueryData(key, latest);
      });
    }

    setState({ path, status: 'connected' });
  };
};

const showing =
  <T>({ path, schema, setState }: EventStreamOptions<T>, publish: Publish): Show =>
  (value) => {
    const parsed = z.safeParse(schema, value);

    if (!parsed.success) {
      setState({ path, status: 'reconnecting' });

      return false;
    }

    publish(parsed.data);

    return true;
  };

const dataListener =
  <T>({ path, setState }: EventStreamOptions<T>, handle: (value: unknown) => void) =>
  (eventData: Event) => {
    if (!(eventData instanceof MessageEvent) || typeof eventData.data !== 'string') return;

    let value: unknown;

    try {
      value = JSON.parse(eventData.data);
    } catch {
      setState({ path, status: 'reconnecting' });

      return;
    }

    handle(value);
  };

const isLivePartialGrowth = (previous: Record<string, unknown>, patch: SnapshotPatch): boolean =>
  patch.drop === undefined &&
  patch.append === undefined &&
  patch.grow === undefined &&
  Object.keys(patch.set).length === 0 &&
  patch.unset.length === 0 &&
  patch.text?.length === 1 &&
  patch.text[0]?.[0] === 'partial' &&
  typeof previous.partial === 'string' &&
  previous.partial.length > 0;

// Rebuilds the value from the stream's last whole one and the patches since, so other writes to
// the query, like a mutation's, don't throw it off. Each connection starts with a whole value.
const splitListeners = <T>(
  options: EventStreamOptions<T>,
  { split, schema }: { split: string; schema: z.core.$ZodObject },
  publish: Publish,
  resync: () => void,
): StreamListener[] => {
  const { event, path, setState } = options;
  const channelKey = partialChannelKey(options.key);
  const held = heldSnapshot(schema, split);

  const track = (value: Record<string, unknown>) => {
    if (typeof value.partial === 'string') publishLivePartial(channelKey, value.partial);
    else clearLivePartial(channelKey);
  };

  const recover = () => {
    held.reset();
    clearLivePartial(channelKey);
    resync();
  };

  const whole = (value: unknown) => {
    const change = held.whole(value);

    if (!change) {
      recover();

      return;
    }

    track(change.next);
    publish(change.next);
  };

  const patch = (value: unknown) => {
    const change = held.patch(value);

    if (!change) {
      recover();

      return;
    }

    const { previous, patch: changes, next } = change;

    if (
      previous &&
      changes &&
      isLivePartialGrowth(previous, changes) &&
      typeof next.partial === 'string' &&
      hasLivePartialListener(channelKey)
    ) {
      publishLivePartial(channelKey, next.partial);
      setState({ path, status: 'connected' });

      return;
    }

    track(next);
    publish(next);
  };

  return [
    ['open', held.reset],
    [event, dataListener(options, whole)],
    [SSE_EVENTS.patch, dataListener(options, patch)],
  ];
};

// Back online, or the app is in front again: a stream that gave up, or went silent while the
// phone slept, like after moving from Wi-Fi to cellular, tries again at once.
const watchStream = (
  state: () => number,
  heardAt: () => number,
  reopen: () => void,
  staleMs = SSE_STALE_MS,
) => {
  const stale = () => state() === EventSource.OPEN && Date.now() - heardAt() > staleMs;

  const dead = () => state() === EventSource.CLOSED || stale();

  const wake = () => {
    if (document.visibilityState === 'visible' && dead()) reopen();
  };

  // A closed stream already retries with backoff; this only catches one that looks open.
  const watchdog = setInterval(() => {
    if (document.visibilityState === 'visible' && stale()) reopen();
  }, staleMs / 3);

  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', wake);

  return () => {
    clearInterval(watchdog);
    window.removeEventListener('online', wake);
    document.removeEventListener('visibilitychange', wake);
  };
};

type StreamListener = [name: string, listener: (eventData: Event) => void];

const eventSource = (path: string, listeners: StreamListener[]) => {
  const connect = () => {
    const opened = openEventSource(path, { withCredentials: true });

    for (const [name, listener] of listeners) opened.addEventListener(name, listener);

    return opened;
  };

  let source = connect();

  const close = () => {
    for (const [name, listener] of listeners) source.removeEventListener(name, listener);

    source.close();
  };

  return {
    state: () => source.readyState,
    close,
    reopen: () => {
      close();
      source = connect();
    },
  };
};

const hearing = (heard: () => void, listener: (eventData: Event) => void) => (eventData: Event) => {
  heard();
  listener(eventData);
};

type StreamHandlers = {
  onOpen: () => void;
  onDrop?: () => void;
  staleMs?: number;
};

const backoff = () => {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  return {
    schedule: (run: () => void) => {
      clearTimeout(timer);
      timer = setTimeout(run, backoffDelay(attempt++));
    },
    cancel: () => clearTimeout(timer),
    reset: () => {
      attempt = 0;
    },
  };
};

export const keepOpen = (
  path: string,
  listeners: StreamListener[],
  { onOpen, onDrop, staleMs }: StreamHandlers,
) => {
  let closed = false;
  const retry = backoff();
  let heardAt = Date.now();
  const heard = () => (heardAt = Date.now());

  // Safari gives up for good after an error response, like a proxy's 502 while the backend
  // restarts, so a closed stream is opened again, backing off. So is one still open after the
  // server's own error event, since only a new connection sends the snapshot again.
  const onError = () => {
    onDrop?.();

    if (stream.state() === EventSource.CONNECTING) {
      retry.cancel();

      return;
    }

    retry.schedule(reopen);
  };

  const handleOpen = () => {
    retry.cancel();
    onOpen();
  };

  const delivered = (listener: (eventData: Event) => void) => (eventData: Event) => {
    retry.reset();
    listener(eventData);
  };

  const stream = eventSource(path, [
    ['open', hearing(heard, handleOpen)],
    [SSE_EVENTS.error, onError],
    // Connecting isn't delivering: only real data resets the retry, or a failing read never backs off.
    ...listeners.map(([name, listener]): StreamListener => [
      name,
      hearing(heard, name === 'open' ? listener : delivered(listener)),
    ]),
    [SSE_EVENTS.ping, heard],
  ]);

  const reopen = () => {
    retry.cancel();

    if (closed) return;

    onDrop?.();
    heard();
    stream.reopen();
  };

  const unwatch = watchStream(
    () => stream.state(),
    () => heardAt,
    reopen,
    staleMs,
  );

  return Object.assign(
    () => {
      closed = true;
      retry.cancel();
      unwatch();
      stream.close();
    },
    { reopen },
  );
};

const noticeListeners = (
  client: QueryClient,
  notices: readonly StreamNotice[] = [],
): StreamListener[] => {
  const seen = new Set<string>();

  return notices.flatMap(({ event, key }) => {
    // A first read still on its way may have left before the change, and a read in flight without
    // data is joined rather than started again, so it's called off first.
    const refetch = () =>
      void client
        .cancelQueries({ queryKey: key })
        .then(() => client.invalidateQueries({ queryKey: key }));

    const id = JSON.stringify(key);
    const first = !seen.has(id);

    seen.add(id);

    return first
      ? ([
          [event, refetch],
          ['open', refetch],
        ] satisfies StreamListener[])
      : ([[event, refetch]] satisfies StreamListener[]);
  });
};

const entryListeners = <T>(options: EventStreamOptions<T>): StreamListener[] => {
  const { path, client, setState, entries } = options;

  if (!entries) return [];

  const { event, schema, family } = entries;

  const set = (value: unknown) => {
    const parsed = z.safeParse(schema, value);

    if (parsed.success) client.setQueryData([...family, entries.key(parsed.data)], parsed.data);
    else setState({ path, status: 'reconnecting' });
  };

  return [
    ['open', () => void client.resetQueries({ queryKey: family })],
    [event, dataListener(options, set)],
  ];
};

export const openEventStream = <T>(input: EventStreamOptions<T>) => {
  let status: EventStreamState['status'] | undefined;

  const options = {
    ...input,
    setState: (state: EventStreamState) => {
      if (status === state.status) return;

      status = state.status;
      input.setState(state);
    },
  };

  const { path, event, split, key, schema, client, setState, notices } = options;
  const id = JSON.stringify(key);
  let closed = false;
  const publish = publishing(options, () => closed);

  const resync = () => {
    setState({ path, status: 'reconnecting' });
    reconnect();
  };

  let reconnect = () => {};

  const listeners: StreamListener[] =
    split && schema instanceof z.core.$ZodObject
      ? splitListeners(options, { split, schema }, publish, resync)
      : [[event, dataListener(options, showing(options, publish))]];

  const close = keepOpen(
    path,
    [...listeners, ...noticeListeners(client, notices), ...entryListeners(options)],
    {
      onOpen: () => {
        streaming.add(id);
        setState({ path, status: 'connected' });
      },
      // Dropped: the query polls again until the stream is back. Only the first drop of a
      // connected stream refetches; each retry while the backend restarts leaves it to polling.
      onDrop: () => {
        const wasConnected = streaming.delete(id);

        setState({ path, status: 'reconnecting' });

        if (!wasConnected) return;

        void client.invalidateQueries({ queryKey: SESSION_KEY });
        void client.invalidateQueries({ queryKey: key });
      },
    },
  );

  reconnect = close.reopen;

  return () => {
    closed = true;
    close();
    streaming.delete(id);
  };
};

// Keys reach the effect as JSON, so a new array each render doesn't open the stream again.
const parseKey = (json: string) => {
  const key: unknown = JSON.parse(json);

  return Array.isArray(key) && key.every((part): part is string => typeof part === 'string')
    ? key
    : undefined;
};

const NoticesSchema = z.array(z.object({ event: z.string(), key: z.array(z.string()) }));

const parseNotices = (json: string) => z.safeParse(NoticesSchema, JSON.parse(json)).data;

export const useEventStream = <T, E = never>(
  path: string | null,
  event: string,
  queryKey: readonly string[],
  schema: z.core.$ZodType<T>,
  split?: string,
  notices?: readonly { event: string; key: readonly string[] }[],
  /** Kept the same between renders, like a module's constant, or the stream opens again. */
  entries?: StreamEntries<E>,
  showsConnection = true,
) => {
  const client = useQueryClient();

  const [state, setState] = useState<EventStreamState>({
    path,
    status: 'connecting',
  });

  const cacheKey = JSON.stringify(queryKey);
  const noticeKeys = notices && JSON.stringify(notices);

  useEffect(() => {
    if (!path) return;

    const key = parseKey(cacheKey);

    if (!key) return;

    return openEventStream({
      path,
      event,
      split,
      key,
      schema,
      client,
      setState,
      notices: noticeKeys === undefined ? undefined : parseNotices(noticeKeys),
      entries,
    });
  }, [path, event, split, cacheKey, noticeKeys, schema, client, entries]);

  const status = state.path === path ? state.status : 'connecting';
  const id = useId();

  useEffect(() => {
    reportStream(id, showsConnection && Boolean(path) && status === 'reconnecting');

    return () => reportStream(id, false);
  }, [id, path, showsConnection, status]);

  return status;
};
