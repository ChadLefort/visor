import { type HeldValue, splitChanges, type Stable } from '@visor/shared/snapshot-patch';
import { SSE_EVENTS } from '@visor/shared/transport';

import { publicFailure } from '../public-error.server';
import { eventStreamResponse, HEARTBEAT_MS } from './response.server';

const MAX_STREAM_BYTES = 1024 * 1024;
const encoder = new TextEncoder();

type StreamSource = {
  request: Request;
  event: string;
  value: () => Promise<unknown>;
  authorized: () => Promise<boolean>;
  intervalMs: number;
  streams: Set<() => void>;
  reads: Set<Promise<void>>;
  /** The commit count that moves whenever the view may have changed. */
  commits: () => number;
  /**
   * A large list in the value, like a conversation's messages. After the first whole value, `patch`
   * events send only its new tail and the other keys that changed (`packages/shared/src/snapshot-patch.ts`).
   */
  split?: string;
  /** The split list's items never change once listed with an `id`, so each is serialized once. */
  stable?: Stable;
  /** Small events sent as they happen, beside the view, until the returned function runs. */
  notices?: (notify: (event: string, data: unknown) => void) => () => void;
  onClose?: () => void;
};

type StreamPump = {
  source: StreamSource;
  controller: ReadableStreamDefaultController<Uint8Array>;
  close: () => void;
  closed: boolean;
  pending: boolean;
  previous: string;
  /** What the client holds of a split value, from what's been sent. */
  held?: HeldValue;
  /** The commit count the last value was read at, and when. */
  readAt: { commits: number; time: number };
  checkedAt: number;
  wroteAt: number;
  /** Since when the consumer has had something left to read. */
  behindSince?: number;
  timer?: ReturnType<typeof setInterval>;
  unsubscribe?: () => void;
};

/** Some of a view lives outside the Harness, like browser tabs and usage, so it's reread anyway. */
const REFRESH_MS = 5_000;

/** Sign-out closes streams at once; this catches a session that expires on its own. */
const SESSION_CHECK_MS = 2_000;

/** How long a consumer, like a phone on a slow link, may stay behind before its stream ends. */
const STALL_MS = 30_000;

const cleanupStream = (pump: StreamPump) => {
  if (pump.closed) return false;

  pump.closed = true;
  clearInterval(pump.timer);
  pump.unsubscribe?.();
  pump.source.request.signal.removeEventListener('abort', pump.close);
  pump.source.streams.delete(pump.close);
  pump.source.onClose?.();

  return true;
};

const enqueue = (pump: StreamPump, data: string) => {
  const chunk = encoder.encode(data);
  const queued = MAX_STREAM_BYTES - (pump.controller.desiredSize ?? MAX_STREAM_BYTES);

  // The watermark bounds backlog, not a single complete snapshot.
  if (queued > 0 && queued + chunk.byteLength > MAX_STREAM_BYTES) {
    if (cleanupStream(pump))
      pump.controller.error(new Error('Stream consumer is too slow. Reconnect to recover.'));

    return;
  }

  pump.controller.enqueue(chunk);
  pump.wroteAt = Date.now();
};

// Checked before anything new is sent, and now and then while a stream is quiet.
const sessionValid = async (pump: StreamPump, sending: boolean) => {
  if (!sending && Date.now() - pump.checkedAt < SESSION_CHECK_MS) return true;

  if (!(await pump.source.authorized())) return false;

  pump.checkedAt = Date.now();

  return true;
};

// Nothing committed and nothing due: no need to read the whole view again.
const unchanged = (pump: StreamPump) =>
  pump.readAt.commits === pump.source.commits() && Date.now() - pump.readAt.time < REFRESH_MS;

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

// What to send for a value: all of it, a patch to what was sent, or nothing.
const changes = (pump: StreamPump, value: unknown) => {
  const { split, stable } = pump.source;

  const record =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

  const items = split && record?.[split];

  if (!split || !record || !Array.isArray(items)) {
    const data = serialize(value);

    pump.held = undefined;

    if (data === pump.previous) return undefined;

    pump.previous = data;

    return { data };
  }

  const { held, event, data } = splitChanges(pump.held, record, split, items, stable);

  pump.held = held;
  pump.previous = '';

  return data === undefined ? undefined : { event, data };
};

// Still reading what was sent, so the next update waits and goes out whole once it catches up.
const behind = (pump: StreamPump) => {
  if ((pump.controller.desiredSize ?? MAX_STREAM_BYTES) >= MAX_STREAM_BYTES) {
    pump.behindSince = undefined;

    return false;
  }

  pump.behindSince ??= Date.now();

  if (Date.now() - pump.behindSince > STALL_MS && cleanupStream(pump))
    pump.controller.error(new Error('Stream consumer is too slow. Reconnect to recover.'));

  return true;
};

const heartbeat = (pump: StreamPump) => {
  if (!behind(pump) && Date.now() - pump.wroteAt >= HEARTBEAT_MS)
    enqueue(pump, `event: ${SSE_EVENTS.ping}\ndata:\n\n`);
};

// Reads the view and sends what changed, or a heartbeat when nothing did.
const sendUpdate = async (pump: StreamPump) => {
  const { value, event, commits } = pump.source;
  const quiet = unchanged(pump);

  if (!(await sessionValid(pump, false))) return pump.close();

  if (quiet) return heartbeat(pump);

  const readAt = { commits: commits(), time: Date.now() };
  // oxlint-disable-next-line react-doctor/async-defer-await -- the stream can close while it reads
  const update = changes(pump, await value());

  if (pump.closed) return;

  pump.readAt = readAt;

  if (!update) return heartbeat(pump);

  // A session can expire or be revoked while the view is being read.
  if (!(await sessionValid(pump, true))) return pump.close();

  enqueue(pump, `event: ${update.event ?? event}\ndata: ${update.data}\n\n`);
};

const failRead = async (pump: StreamPump, error: unknown) => {
  // Tried again after the next commit or refresh, not on every tick.
  pump.readAt = { commits: pump.source.commits(), time: Date.now() };

  if (pump.closed) return;

  // A conversation removed while open, like by chat cleanup, has nothing more to send.
  if (publicFailure(error).status === 404 || !(await pump.source.authorized())) pump.close();
  else
    enqueue(
      pump,
      `event: ${SSE_EVENTS.error}\ndata: {"error":"Snapshot unavailable; reconnect to recover."}\n\n`,
    );
};

const send = async (pump: StreamPump) => {
  if (pump.closed) return;

  // A slow read still gets heartbeats, so the proxy keeps the stream open meanwhile.
  if (pump.pending) return heartbeat(pump);

  if (behind(pump)) return;

  pump.pending = true;

  try {
    await sendUpdate(pump);
  } catch (error) {
    await failRead(pump, error);
  } finally {
    pump.pending = false;
  }
};

const startStream = (pump: StreamPump) => {
  const { request, streams, reads, intervalMs } = pump.source;

  streams.add(pump.close);
  request.signal.addEventListener('abort', pump.close, { once: true });

  if (request.signal.aborted) pump.close();
  else {
    const startSend = () => {
      const read = send(pump);

      reads.add(read);
      void read.finally(() => reads.delete(read));
    };

    pump.timer = setInterval(startSend, intervalMs);
    pump.unsubscribe = pump.source.notices?.((event, data) => {
      if (!pump.closed) enqueue(pump, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    });
    startSend();
  }
};

const createPump = (
  source: StreamSource,
  controller: ReadableStreamDefaultController<Uint8Array>,
) => {
  const pump: StreamPump = {
    source,
    controller,
    close: () => {
      if (cleanupStream(pump)) controller.close();
    },
    closed: false,
    pending: false,
    previous: '',
    readAt: { commits: -1, time: 0 },
    checkedAt: 0,
    wroteAt: Date.now(),
  };

  return pump;
};

/** The open streams, which close together, and the reads still running, which shutdown waits for. */
export type ViewStreams = Pick<StreamSource, 'streams' | 'reads'>;

/**
 * A view as server-sent events: rereads `value` every `intervalMs` once `commits` has moved or a
 * refresh is due, sends what changed, and ends when the session does or the consumer falls behind.
 */
export const viewStream = (
  { streams, reads }: ViewStreams,
  request: Request,
  view: Omit<StreamSource, 'request' | 'streams' | 'reads'>,
) => {
  const source: StreamSource = { ...view, request, streams, reads };

  let pump: StreamPump | undefined;

  const output = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const started = createPump(source, controller);

        pump = started;
        startStream(started);
      },
      cancel() {
        if (pump) cleanupStream(pump);
      },
    },
    { highWaterMark: MAX_STREAM_BYTES, size: (chunk) => chunk?.byteLength ?? 0 },
  );

  return eventStreamResponse(output);
};
