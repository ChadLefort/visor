import { splitChanges } from '@visor/shared/streams/snapshot-patch';
import type { HeldValue, Stable } from '@visor/shared/streams/snapshot-patch';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import * as z from 'zod/mini';

import { publicFailure } from '../public-error.server';
import { ownedEventStream } from './response.server';
import type { OwnedEvents } from './response.server';

const MAX_STREAM_BYTES = 1024 * 1024;

type View = {
  event: string;
  value: () => Promise<unknown>;
  authorized: () => Promise<boolean>;
  gapMs: number;
  commits: () => number;
  wake: (woken: () => void) => () => void;
  /**
   * A large list in the value, like a conversation's messages. After the first whole value, `patch`
   * events send only its new tail and the other keys that changed (`packages/shared/src/streams/snapshot-patch.ts`).
   */
  split?: string;
  /** The split list's items never change once listed with an `id`, so each is serialized once. */
  stable?: Stable;
  grows?: boolean;
  watch?: (changed: () => void) => () => void;
  notices?: (notify: (event: string, data: unknown) => void) => () => void;
  onClose?: () => void;
};

type StreamPump = {
  view: View;
  events: OwnedEvents;
  pending: boolean;
  again: boolean;
  previous: string;
  held?: HeldValue;
  readAt: { commits: number; time: number };
  behindSince?: number;
};

/** Some of a view lives outside the Harness, like browser tabs and usage, so it's reread anyway. */
const REFRESH_MS = 5000;

const STALL_MS = 30_000;

const reread = (pump: StreamPump) => {
  pump.readAt = { commits: -1, time: 0 };
};

const unchanged = (pump: StreamPump) => pump.readAt.commits === pump.view.commits();

const SETTLE_MS = 30;

const untilNextRead = ({ view, readAt }: StreamPump) =>
  Math.min(Math.max(readAt.time + view.gapMs - Date.now(), SETTLE_MS), view.gapMs);

// Streams sharing one read, like the dashboard's, serialize it once between them.
const serialized = new WeakMap<object, string>();

const serialize = (value: unknown) => {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);

  const known = serialized.get(value);

  if (known !== undefined) return known;

  const data = JSON.stringify(value);

  serialized.set(value, data);

  return data;
};

const RecordSchema = z.record(z.string(), z.unknown());

const changes = (pump: StreamPump, value: unknown) => {
  const { split, stable, grows } = pump.view;

  const record = split ? RecordSchema.safeParse(value).data : undefined;

  const items = split && record?.[split];

  if (!split || !record || !Array.isArray(items)) {
    const data = serialize(value);

    pump.held = undefined;

    if (data === pump.previous) return undefined;

    pump.previous = data;

    return { data };
  }

  const { held, event, data } = splitChanges(pump.held, record, split, items, {
    stable,
    grows,
  });

  pump.held = held;
  pump.previous = '';

  return data === undefined ? undefined : { event, data };
};

// oxlint-disable-next-line visor/comments -- views may skip intermediate states
// A view can skip the states between reads, so one the client hasn't caught up on yet waits rather
// than queueing more behind it, and only a client stalled for half a minute is cut off.
const behind = (pump: StreamPump) => {
  if (pump.events.queued() <= 0) {
    pump.behindSince = undefined;

    return false;
  }

  pump.behindSince ??= Date.now();

  if (Date.now() - pump.behindSince > STALL_MS) pump.events.tooSlow();

  return true;
};

const sendUpdate = async (pump: StreamPump) => {
  const { value, event, commits, authorized } = pump.view;

  if (unchanged(pump)) return;

  const readAt = { commits: commits(), time: Date.now() };
  const update = changes(pump, await value());

  if (pump.events.closed()) return;

  pump.readAt = readAt;

  if (!update) return;

  if (!(await authorized())) return pump.events.close();

  pump.events.send(update.event ?? event, update.data);
};

const failRead = async (pump: StreamPump, error: unknown) => {
  pump.readAt = { commits: pump.view.commits(), time: Date.now() };

  if (pump.events.closed()) return;

  if (publicFailure(error).status === 404 || !(await pump.view.authorized())) pump.events.close();
  else {
    pump.events.send(SSE_EVENTS.error, '{"error":"Snapshot unavailable; reconnect to recover."}');
  }
};

const send = async (pump: StreamPump) => {
  if (pump.events.closed() || behind(pump) || pump.pending) return;

  pump.pending = true;

  try {
    await sendUpdate(pump);
  } catch (error) {
    await failRead(pump, error);
  } finally {
    pump.pending = false;
  }

  if (pump.again) {
    pump.again = false;
    reread(pump);
    await send(pump);
  }
};

const startPump = (pump: StreamPump, reads: ViewStreams['reads']) => {
  let next: ReturnType<typeof setTimeout> | undefined;
  let refresh: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    clearTimeout(next);
    clearTimeout(refresh);
    next = undefined;
  };

  const readIn = (ms: number) => {
    next = setTimeout(read, ms);
  };

  const wake = () => {
    if (!pump.pending && next === undefined && !unchanged(pump)) readIn(untilNextRead(pump));
  };

  const readAgain = () => {
    reread(pump);
    read();
  };

  const wait = () => {
    if (pump.events.closed()) return;

    if (pump.behindSince !== undefined) {
      readIn(pump.view.gapMs);

      return;
    }

    refresh = setTimeout(readAgain, REFRESH_MS);
    wake();
  };

  function read() {
    stop();

    const reading = send(pump).then(wait);

    reads.add(reading);
    void reading.finally(() => reads.delete(reading));
  }

  return { read, readAgain, wake, stop };
};

export type ViewStreams = { streams: Set<() => void>; reads: Set<Promise<void>> };

export const viewStream = ({ streams, reads }: ViewStreams, request: Request, view: View) => {
  const source: View = { ...view, authorized: () => view.authorized().catch(() => false) };

  return ownedEventStream(
    request,
    { streams, authorized: source.authorized, finish: view.onClose },
    { backlog: MAX_STREAM_BYTES, ping: `event: ${SSE_EVENTS.ping}\ndata:\n\n` },
    (events) => {
      const pump: StreamPump = {
        view: source,
        events,
        pending: false,
        again: false,
        previous: '',
        readAt: { commits: -1, time: 0 },
      };

      const { read, readAgain, wake, stop } = startPump(pump, reads);
      const unwake = view.wake(wake);

      const unwatch = view.watch?.(() => {
        if (pump.pending) {
          pump.again = true;

          return;
        }

        readAgain();
      });

      const unsubscribe = view.notices?.((event, data) => events.send(event, JSON.stringify(data)));

      read();

      return () => {
        stop();
        unwake();
        unwatch?.();
        unsubscribe?.();
      };
    },
  );
};
