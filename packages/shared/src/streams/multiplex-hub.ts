import * as z from 'zod/mini';

import {
  ChannelIdSchema,
  isMultiplexedStreamPath,
  MAX_MULTIPLEX_CHANNELS,
  MAX_MULTIPLEX_SESSIONS,
  MULTIPLEX_EVENTS,
} from './multiplex';
import type { ChannelEndReason, RejectedChannel } from './multiplex';

const DEFAULT_BACKLOG_BYTES = 16 * 1024 * 1024;
const CONTROL_RESERVE_BYTES = 64 * 1024;
const encoder = new TextEncoder();

export const StreamSessionParamSchema = z.object({
  id: z.string().check(z.regex(/^[0-9a-f-]{36}$/)),
});

export const StreamChannelOpenSchema = z.object({
  id: ChannelIdSchema,
  path: z.string().check(z.minLength(1), z.maxLength(4096)),
});

export type StreamChannelOpen = z.infer<typeof StreamChannelOpenSchema>;

export const StreamOpenBatchSchema = z.object({
  channels: z
    .array(StreamChannelOpenSchema)
    .check(z.minLength(1), z.maxLength(MAX_MULTIPLEX_CHANNELS)),
});

export const StreamCloseBatchSchema = z.object({
  ids: z.array(ChannelIdSchema).check(z.minLength(1), z.maxLength(MAX_MULTIPLEX_CHANNELS)),
});

export const createSseParser = (onEvent: (event: string, data: string) => void) => {
  let buffer = '';
  let sawCarriageReturn = false;
  let eventName = '';
  let dataLines: string[] = [];

  const flushEvent = () => {
    if (dataLines.length > 0) {
      onEvent(eventName || 'message', dataLines.join('\n'));
    }

    eventName = '';
    dataLines = [];
  };

  const handleLine = (line: string) => {
    if (line === '') {
      flushEvent();

      return;
    }

    if (line.startsWith(':')) {
      return;
    }

    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const raw = colon === -1 ? '' : line.slice(colon + 1);
    const value = raw.startsWith(' ') ? raw.slice(1) : raw;

    if (field === 'event') {
      eventName = value;
    } else if (field === 'data') {
      dataLines.push(value);
    }
  };

  const feed = (chunk: string) => {
    let start = 0;

    if (sawCarriageReturn) {
      sawCarriageReturn = false;

      if (chunk.startsWith('\n')) {
        start = 1;
      }
    }

    for (let index = start; index < chunk.length; index += 1) {
      const char = chunk[index];

      if (char !== '\n' && char !== '\r') {
        continue;
      }

      handleLine(buffer + chunk.slice(start, index));
      buffer = '';

      if (char === '\r') {
        if (index + 1 < chunk.length && chunk[index + 1] === '\n') {
          index += 1;
        } else if (index + 1 === chunk.length) {
          sawCarriageReturn = true;
        }
      }

      start = index + 1;
    }

    if (start < chunk.length) {
      buffer += chunk.slice(start);
    }
  };

  return {
    feed,
    finish: () => {
      if (buffer.length > 0) {
        handleLine(buffer);
        buffer = '';
      }
    },
  };
};

const forwardStreamHeaders = (source: Headers) => {
  const headers = new Headers(source);

  headers.delete('content-length');
  headers.delete('content-type');
  headers.delete('transfer-encoding');
  headers.delete('x-visor-loopback');
  headers.set('accept', 'text/event-stream');

  return headers;
};

type StreamHandlers = {
  active: () => boolean;
  open: () => void;
  event: (event: string, data: string) => void;
  end: (reason: ChannelEndReason) => void;
};

const isEventStreamResponse = (response: Response) =>
  response.ok &&
  response.body !== null &&
  (response.headers.get('content-type') ?? '').toLowerCase().includes('text/event-stream');

const pumpSseResponse = async (
  response: Response,
  signal: AbortSignal,
  handlers: StreamHandlers,
) => {
  if (!isEventStreamResponse(response) || !response.body) {
    await response.body?.cancel().catch(() => {});
    handlers.end('refused');

    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser(handlers.event);

  const stopReading = () => {
    void reader.cancel().catch(() => {});
  };

  signal.addEventListener('abort', stopReading, { once: true });
  handlers.open();

  try {
    while (handlers.active()) {
      const read = await reader.read();

      if (read.done || !handlers.active()) {
        break;
      }

      parser.feed(decoder.decode(read.value, { stream: true }));
    }

    if (handlers.active()) {
      const tail = decoder.decode();

      if (tail) {
        parser.feed(tail);
      }

      parser.finish();
    }
  } finally {
    signal.removeEventListener('abort', stopReading);
    await reader.cancel().catch(() => {});
    handlers.end('ended');
  }
};

type QueuedFrame = {
  channelId?: string;
  chunk: Uint8Array;
};

type FrameQueue = {
  backlog: number;
  channelBacklog: number;
  frames: (QueuedFrame | undefined)[];
  queuedByChannel: Map<string, number>;
  head: number;
  dataQueued: number;
  controlQueued: number;
};

const clearFrameQueue = (queue: FrameQueue) => {
  queue.frames.length = 0;
  queue.head = 0;
  queue.dataQueued = 0;
  queue.controlQueued = 0;
  queue.queuedByChannel.clear();
};

const dropChannelFrames = (queue: FrameQueue, channelId: string) => {
  const queued = queue.queuedByChannel.get(channelId);

  if (!queued) {
    return;
  }

  queue.queuedByChannel.delete(channelId);
  queue.dataQueued -= queued;

  let write = 0;

  for (let read = queue.head; read < queue.frames.length; read += 1) {
    const frame = queue.frames[read];

    if (frame && frame.channelId !== channelId) {
      queue.frames[write] = frame;
      write += 1;
    }
  }

  queue.frames.length = write;
  queue.head = 0;
};

const dequeueFrame = (queue: FrameQueue) => {
  if (queue.head >= queue.frames.length) {
    return undefined;
  }

  const frame = queue.frames[queue.head];

  queue.frames[queue.head] = undefined;
  queue.head += 1;

  if (queue.head >= queue.frames.length) {
    queue.frames.length = 0;
    queue.head = 0;
  } else if (queue.head > 64 && queue.head * 2 >= queue.frames.length) {
    queue.frames.copyWithin(0, queue.head);
    queue.frames.length -= queue.head;
    queue.head = 0;
  }

  if (!frame) {
    return undefined;
  }

  const size = frame.chunk.byteLength;

  if (frame.channelId === undefined) {
    queue.controlQueued -= size;
  } else {
    queue.dataQueued -= size;

    const remaining = (queue.queuedByChannel.get(frame.channelId) ?? 0) - size;

    if (remaining > 0) {
      queue.queuedByChannel.set(frame.channelId, remaining);
    } else {
      queue.queuedByChannel.delete(frame.channelId);
    }
  }

  return frame.chunk;
};

const pushControlFrame = (queue: FrameQueue, chunk: Uint8Array) => {
  if (queue.controlQueued + chunk.byteLength > CONTROL_RESERVE_BYTES) {
    return false;
  }

  queue.frames.push({ chunk });
  queue.controlQueued += chunk.byteLength;

  return true;
};

const pushChannelFrame = (queue: FrameQueue, channelId: string, chunk: Uint8Array) => {
  const size = chunk.byteLength;
  const channelQueued = queue.queuedByChannel.get(channelId) ?? 0;

  if (
    (channelQueued > 0 && channelQueued + size > queue.channelBacklog) ||
    queue.dataQueued + size > queue.backlog
  ) {
    dropChannelFrames(queue, channelId);

    return false;
  }

  queue.frames.push({ channelId, chunk });
  queue.dataQueued += size;
  queue.queuedByChannel.set(channelId, channelQueued + size);

  return true;
};

const createFrameQueue = (options: MultiplexStreamOptions): FrameQueue => {
  const backlog = options.backlog ?? DEFAULT_BACKLOG_BYTES;
  const defaultChannelBacklog = Math.max(1, Math.floor(backlog / 4));

  return {
    backlog,
    channelBacklog: Math.min(options.channelBacklog ?? defaultChannelBacklog, backlog),
    frames: [],
    queuedByChannel: new Map(),
    head: 0,
    dataQueued: 0,
    controlQueued: 0,
  };
};

export type MultiplexSink = {
  send: (event: string, data: string) => void;
  sendChannel: (channelId: string, event: string, data: string) => boolean;
  dropChannel: (channelId: string) => void;
  closed: () => boolean;
};

type BoundedMultiplexSink = MultiplexSink & {
  close: () => void;
};

export type MultiplexStreamOptions = {
  backlog?: number;
  channelBacklog?: number;
};

type StreamControllerState = {
  queue: FrameQueue;
  waiting: boolean;
  closed: boolean;
  stop?: () => void;
  close: () => void;
};

const encodeEvent = (event: string, data: string) =>
  encoder.encode(`event: ${event}\ndata: ${data}\n\n`);

const createBoundedSink = (
  state: StreamControllerState,
  controller: ReadableStreamDefaultController<Uint8Array>,
): BoundedMultiplexSink => {
  const enqueue = (chunk: Uint8Array) => {
    try {
      controller.enqueue(chunk);
    } catch {
      state.close();
    }
  };

  return {
    send: (event, data) => {
      if (state.closed) {
        return;
      }

      const chunk = encodeEvent(event, data);

      if (state.waiting) {
        state.waiting = false;
        enqueue(chunk);

        return;
      }

      if (!pushControlFrame(state.queue, chunk)) {
        state.close();
      }
    },
    sendChannel: (channelId, event, data) => {
      if (state.closed) {
        return true;
      }

      const chunk = encodeEvent(event, data);

      if (chunk.byteLength > state.queue.backlog) {
        dropChannelFrames(state.queue, channelId);

        return false;
      }

      if (state.waiting) {
        state.waiting = false;
        enqueue(chunk);

        return true;
      }

      return pushChannelFrame(state.queue, channelId, chunk);
    },
    dropChannel: (channelId) => dropChannelFrames(state.queue, channelId),
    close: () => state.close(),
    closed: () => state.closed,
  };
};

export const createMultiplexStream = (
  options: MultiplexStreamOptions,
  open: (sink: BoundedMultiplexSink) => () => void,
) => {
  const state: StreamControllerState = {
    queue: createFrameQueue(options),
    waiting: false,
    closed: false,
    close: () => {},
  };

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        state.close = () => {
          if (state.closed) {
            return;
          }

          state.closed = true;
          state.waiting = false;
          clearFrameQueue(state.queue);
          state.stop?.();

          try {
            controller.close();
          } catch {
            // Already closed when the client disconnected.
          }
        };

        const stopSource = open(createBoundedSink(state, controller));

        if (state.closed) {
          stopSource();
        } else {
          state.stop = stopSource;
        }
      },
      pull(controller) {
        const next = dequeueFrame(state.queue);

        if (next) {
          controller.enqueue(next);
        } else {
          state.waiting = true;
        }
      },
      cancel() {
        state.close();
      },
    },
    { highWaterMark: 0 },
  );
};

type MultiplexSession = MultiplexSink & {
  owner: string;
  channels: Map<string, AbortController>;
};

export type OpenChannelsInput = {
  id: string;
  owner: string;
  channels: readonly StreamChannelOpen[];
  baseUrl: string;
  headers: Headers;
  dispatch: (request: Request) => Promise<Response>;
};

const sendChannelEnd = (session: MultiplexSession, id: string, reason: ChannelEndReason) => {
  if (!session.closed()) {
    session.send(MULTIPLEX_EVENTS.channelEnd, JSON.stringify({ id, reason }));
  }
};

const evictChannel = (session: MultiplexSession, id: string) => {
  const controller = session.channels.get(id);

  if (!controller) {
    return;
  }

  session.channels.delete(id);
  controller.abort();
  sendChannelEnd(session, id, 'evicted');
};

const sendChannel = (session: MultiplexSession, channelId: string, event: string, data: string) => {
  if (!session.sendChannel(channelId, event, data)) {
    evictChannel(session, channelId);
  }
};

const runChannel = async (
  session: MultiplexSession,
  channel: StreamChannelOpen,
  controller: AbortController,
  request: Request,
  dispatch: (request: Request) => Promise<Response>,
) => {
  const current = () =>
    !controller.signal.aborted &&
    !session.closed() &&
    session.channels.get(channel.id) === controller;

  const finish = (reason: ChannelEndReason) => {
    const owned = session.channels.get(channel.id) === controller;

    if (owned) {
      session.channels.delete(channel.id);
    }

    if (owned && !controller.signal.aborted) {
      sendChannelEnd(session, channel.id, reason);
    }
  };

  try {
    const response = await dispatch(request);

    if (!current()) {
      await response.body?.cancel().catch(() => {});
      finish('ended');

      return;
    }

    await pumpSseResponse(response, controller.signal, {
      active: current,
      open: () => {
        if (current()) {
          sendChannel(
            session,
            channel.id,
            MULTIPLEX_EVENTS.channelOpen,
            JSON.stringify({ id: channel.id }),
          );
        }
      },
      event: (event, data) => {
        if (current()) {
          sendChannel(
            session,
            channel.id,
            MULTIPLEX_EVENTS.channelEvent,
            JSON.stringify({ id: channel.id, event, data }),
          );
        }
      },
      end: finish,
    });
  } catch {
    finish('ended');
  }
};

const admitChannels = (
  session: MultiplexSession,
  { channels, baseUrl, headers, dispatch }: OpenChannelsInput,
): RejectedChannel[] => {
  const rejected: RejectedChannel[] = [];
  let forwarded: Headers | undefined;

  for (const channel of channels) {
    if (!isMultiplexedStreamPath(channel.path)) {
      rejected.push({ id: channel.id, reason: 'invalid' });
      continue;
    }

    const existing = session.channels.get(channel.id);

    if (!existing && session.channels.size >= MAX_MULTIPLEX_CHANNELS) {
      rejected.push({ id: channel.id, reason: 'full' });
      continue;
    }

    if (existing) {
      session.channels.delete(channel.id);
      existing.abort();
      session.dropChannel(channel.id);
    }

    const controller = new AbortController();

    session.channels.set(channel.id, controller);
    forwarded ??= forwardStreamHeaders(headers);

    const request = new Request(new URL(channel.path, baseUrl), {
      method: 'GET',
      headers: new Headers(forwarded),
      signal: controller.signal,
    });

    void runChannel(session, channel, controller, request, dispatch);
  }

  return rejected;
};

export const createMultiplexHub = (maxSessions = MAX_MULTIPLEX_SESSIONS) => {
  const sessions = new Map<string, MultiplexSession>();

  const ownedSession = (id: string, owner: string) => {
    const session = sessions.get(id);

    return session && session.owner === owner ? session : undefined;
  };

  const disposeSession = (id: string) => {
    const session = sessions.get(id);

    if (!session) {
      return;
    }

    sessions.delete(id);

    for (const controller of session.channels.values()) {
      controller.abort();
    }

    session.channels.clear();
  };

  return {
    openSession: (owner: string, sink: MultiplexSink) => {
      if (sessions.size >= maxSessions) {
        return undefined;
      }

      const id = crypto.randomUUID();

      sessions.set(id, { ...sink, owner, channels: new Map() });
      sink.send(MULTIPLEX_EVENTS.session, JSON.stringify(id));

      return { id, dispose: () => disposeSession(id) };
    },
    openChannels: (input: OpenChannelsInput): RejectedChannel[] | undefined => {
      const session = ownedSession(input.id, input.owner);

      return session && !session.closed() ? admitChannels(session, input) : undefined;
    },
    closeChannels: (id: string, owner: string, ids: readonly string[]) => {
      const session = ownedSession(id, owner);

      if (!session) {
        return false;
      }

      for (const channelId of ids) {
        const controller = session.channels.get(channelId);

        if (controller) {
          session.channels.delete(channelId);
          controller.abort();
          session.dropChannel(channelId);
        }
      }

      return true;
    },
    closeAll: () => {
      for (const id of sessions.keys()) {
        disposeSession(id);
      }
    },
  };
};
