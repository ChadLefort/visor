import * as z from 'zod/mini';

import {
  ChannelIdSchema,
  isMultiplexedStreamPath,
  MAX_MULTIPLEX_CHANNELS,
  MAX_MULTIPLEX_SESSIONS,
  MULTIPLEX_EVENTS,
} from './multiplex';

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
  open: () => void;
  event: (event: string, data: string) => void;
  end: () => void;
};

const isEventStreamResponse = (response: Response) =>
  response.ok &&
  response.body !== null &&
  (response.headers.get('content-type') ?? '').toLowerCase().includes('text/event-stream');

const pumpSseResponse = async (response: Response, handlers: StreamHandlers) => {
  if (!isEventStreamResponse(response) || !response.body) {
    await response.body?.cancel().catch(() => {});
    handlers.end();

    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser(handlers.event);

  handlers.open();

  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      parser.feed(decoder.decode(read.value, { stream: true }));
    }

    const tail = decoder.decode();

    if (tail) {
      parser.feed(tail);
    }

    parser.finish();
  } finally {
    await reader.cancel().catch(() => {});
    handlers.end();
  }
};

type MultiplexSink = {
  send: (event: string, data: string) => void;
  closed: () => boolean;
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

export type OpenChannelsResult = 'ok' | 'gone' | 'invalid' | 'full';

const nextChannelCount = (
  existing: ReadonlyMap<string, AbortController>,
  incoming: readonly StreamChannelOpen[],
) => {
  const ids = new Set(existing.keys());

  for (const { id } of incoming) {
    ids.add(id);
  }

  return ids.size;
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

  const finish = () => {
    const owned = session.channels.get(channel.id) === controller;

    if (owned) {
      session.channels.delete(channel.id);
    }

    if (owned && !controller.signal.aborted && !session.closed()) {
      session.send(MULTIPLEX_EVENTS.channelEnd, JSON.stringify({ id: channel.id }));
    }
  };

  try {
    const response = await dispatch(request);

    if (!current()) {
      await response.body?.cancel().catch(() => {});
      finish();

      return;
    }

    await pumpSseResponse(response, {
      open: () => {
        if (current()) {
          session.send(MULTIPLEX_EVENTS.channelOpen, JSON.stringify({ id: channel.id }));
        }
      },
      event: (event, data) => {
        if (current()) {
          session.send(
            MULTIPLEX_EVENTS.channelEvent,
            JSON.stringify({ id: channel.id, event, data }),
          );
        }
      },
      end: finish,
    });
  } catch {
    finish();
  }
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
    openChannels: ({
      id,
      owner,
      channels,
      baseUrl,
      headers,
      dispatch,
    }: OpenChannelsInput): OpenChannelsResult => {
      const session = ownedSession(id, owner);

      if (!session || session.closed()) {
        return 'gone';
      }

      if (channels.some((channel) => !isMultiplexedStreamPath(channel.path))) {
        return 'invalid';
      }

      if (nextChannelCount(session.channels, channels) > MAX_MULTIPLEX_CHANNELS) {
        return 'full';
      }

      const forwarded = forwardStreamHeaders(headers);

      for (const channel of channels) {
        session.channels.get(channel.id)?.abort();

        const controller = new AbortController();

        session.channels.set(channel.id, controller);

        const request = new Request(new URL(channel.path, baseUrl), {
          method: 'GET',
          headers: new Headers(forwarded),
          signal: controller.signal,
        });

        void runChannel(session, channel, controller, request, dispatch);
      }

      return 'ok';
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
