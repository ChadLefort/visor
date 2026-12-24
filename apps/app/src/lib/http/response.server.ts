import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import { BoundedBodyError, readBounded } from '@visor/shared/bounded-body';
import { imageType } from '@visor/shared/images/local-images';
import { contains } from '@visor/shared/profile/paths.node';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { SSE_EVENTS, SSE_PING_MS } from '@visor/shared/streams/transport';
import * as z from 'zod';

const MAX_BODY_BYTES = 65_536;

export const BODY_TIMEOUT = 'Request body took too long.';

/**
 * How long a body of up to `limit` bytes may take to arrive: 10 seconds, plus its limit at about
 * 1 Mbit/s. A stalled body then gives its admission slot back, and the largest upload (35 MB of
 * base64) still has over four minutes.
 */
export const bodyDeadline = (limit: number) => 10_000 + Math.ceil(limit / 128);

export const securityHeaders = (
  nonce?: string,
  instances: readonly string[] = [],
  reports?: string,
) => ({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${nonce ? ` 'nonce-${nonce}'` : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'${reports ? ` ${reports}` : ''}; frame-src ${["'self'", ...instances].join(' ')}; frame-ancestors ${instances.length ? instances.join(' ') : "'none'"}; base-uri 'none'; form-action 'self'`,
});

export const pageHeaders = (
  source: Headers,
  nonce: string,
  instances: readonly string[],
  reports?: string,
) => {
  const headers = new Headers(source);

  for (const [name, value] of Object.entries(securityHeaders(nonce, instances, reports))) {
    if (name !== 'Content-Security-Policy' || !headers.has(name)) headers.set(name, value);
  }

  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');

  return headers;
};

export const json = (status: number, value: unknown, extra?: HeadersInit) => {
  const headers = new Headers(extra);

  for (const [name, value] of Object.entries(securityHeaders())) headers.set(name, value);

  headers.set('Cache-Control', 'no-store');

  return Response.json(value, { status, headers });
};

const outside = async (path: string, within: string) =>
  !contains(await realpath(within).catch(() => within), await realpath(path).catch(() => path));

export const localImage = async (path: string, within?: string) => {
  const type = imageType(path);
  const file = Bun.file(path);

  if (
    !type ||
    !isAbsolute(path) ||
    (within !== undefined && (await outside(path, within))) ||
    !(await file.exists()) ||
    file.size > 10 * 1024 * 1024
  ) {
    return json(404, { error: 'That picture isn’t on this Mac.' });
  }

  // A reply's picture can be rewritten in place, like each morning's doorbell frame.
  return new Response(file, {
    headers: { ...securityHeaders(), 'Content-Type': type, 'Cache-Control': 'private, no-cache' },
  });
};

/** A voice clip's audio; Bun answers range requests, so the player can seek. */
export const audioFile = (path: string) =>
  new Response(Bun.file(path), {
    headers: {
      ...securityHeaders(),
      'Content-Type': 'audio/mp4',
      'Cache-Control': 'private, max-age=86400',
    },
  });

const BodySchema = z.record(z.string(), z.unknown());

export const parseBody = (data: Uint8Array): Record<string, unknown> => {
  let value: unknown;

  try {
    value = JSON.parse(new TextDecoder().decode(data) || '{}');
  } catch {
    throw new RequestError('invalid-request', 'Expected valid JSON.');
  }

  const parsed = BodySchema.safeParse(value);

  if (!parsed.success) throw new RequestError('invalid-request', 'Expected a JSON object.');

  return parsed.data;
};

export const readBodyBytes = (
  request: Request,
  limit = MAX_BODY_BYTES,
  deadline = bodyDeadline(limit),
): Promise<Uint8Array> =>
  readBounded(request.body, { limit, deadline, signal: request.signal }).catch((error: unknown) => {
    if (!(error instanceof BoundedBodyError)) throw error;

    if (error.reason === 'timeout') throw new RequestError('body-timeout', BODY_TIMEOUT);

    if (error.reason === 'too-large') {
      throw new RequestError('invalid-request', 'Request is too large.');
    }

    throw new DOMException('Request cancelled.', 'AbortError');
  });

export const readBody = async (
  request: Request,
  limit = MAX_BODY_BYTES,
  deadline = bodyDeadline(limit),
): Promise<Record<string, unknown>> => parseBody(await readBodyBytes(request, limit, deadline));

export const body = async <S extends z.core.$ZodType>(
  request: Request,
  schema: S,
  { message, limit }: { message?: string; limit?: number } = {},
) => parseRequest(schema, await readBody(request, limit), message);

const EVENT_STREAM_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache, no-transform',
  'X-Accel-Buffering': 'no',
};

export const eventStreamResponse = (body: ReadableStream<Uint8Array>) =>
  new Response(body, { headers: EVENT_STREAM_HEADERS });

const eventStream = (
  backlog: number,
  open: (controller: ReadableStreamDefaultController<Uint8Array>) => () => void,
) => {
  let close = () => {};

  return eventStreamResponse(
    new ReadableStream<Uint8Array>(
      {
        start(controller) {
          close = open(controller);
        },
        cancel() {
          close();
        },
      },
      { highWaterMark: backlog, size: (chunk) => chunk?.byteLength ?? 0 },
    ),
  );
};

/** Every heartbeat, named so that a client which drops a stream it hears nothing from hears it. */
export const NAMED_PING = { text: `event: ${SSE_EVENTS.ping}\ndata: {}\n\n`, every: 1 };

const encoder = new TextEncoder();

export type StreamHooks = {
  streams: Set<() => void>;
  authorized: () => Promise<boolean>;
  finish?: () => void;
  heartbeat?: number;
};

export const ownStream = (
  request: Request,
  { streams, authorized, finish, heartbeat = SSE_PING_MS }: StreamHooks,
  end: () => void,
  beat?: () => void,
) => {
  if (request.signal.aborted) {
    finish?.();
    end();

    return { close: () => {}, closed: () => true };
  }

  let closed = false;

  const close = () => {
    if (closed) return;

    closed = true;
    clearInterval(check);
    streams.delete(close);
    request.signal.removeEventListener('abort', close);
    finish?.();
    end();
  };

  const tick = async () => {
    if (closed) return;

    if (!(await authorized().catch(() => false))) close();
    else if (!closed) beat?.();
  };

  const check = setInterval(() => {
    void tick();
  }, heartbeat);

  streams.add(close);
  request.signal.addEventListener('abort', close, { once: true });

  return { close, closed: () => closed };
};

export type OwnedEvents = {
  send: (event: string, data: string) => void;
  write: (text: string) => void;
  close: () => void;
  closed: () => boolean;
  queued: () => number;
  tooSlow: () => void;
};

type OwnedOptions = {
  backlog: number;
  ping?: string;
  namedPing?: { text: string; every: number };
};

export const ownedEventStream = (
  request: Request,
  hooks: StreamHooks,
  { backlog, ping = ': ping\n\n', namedPing }: OwnedOptions,
  open: (events: OwnedEvents) => () => void,
) =>
  eventStream(backlog, (controller) => {
    let stop: (() => void) | undefined;
    let beats = 0;

    const queued = () => backlog - (controller.desiredSize ?? backlog);

    const tooSlow = () => {
      if (owned.closed()) return;

      controller.error(new Error('Stream consumer is too slow. Reconnect to recover.'));
      owned.close();
    };

    const write = (text: string) => {
      if (owned.closed()) return;

      const chunk = encoder.encode(text);
      const waiting = queued();

      if (waiting > 0 && waiting + chunk.byteLength > backlog) tooSlow();
      else controller.enqueue(chunk);
    };

    const owned = ownStream(
      request,
      hooks,
      () => {
        stop?.();

        try {
          controller.close();
        } catch {
          // Already closed if the client's the one that went away, or errored if it fell behind.
        }
      },
      () => {
        beats++;

        // oxlint-disable-next-line visor/comments -- views give clients 30 s to catch up
        // A stream still sending isn't idle, and a ping queued behind its backlog would cut off a
        // client that a view gives half a minute to catch up.
        if (queued() > 0) return;

        write(namedPing && beats % namedPing.every === 0 ? namedPing.text : ping);
      },
    );

    const stopSource = open({
      send: (event, data) => write(`event: ${event}\ndata: ${data}\n\n`),
      write,
      close: owned.close,
      closed: owned.closed,
      queued,
      tooSlow,
    });

    // A source can end before `open` returns, like a language server that can't start.
    if (owned.closed()) stopSource();
    else stop = stopSource;

    return owned.close;
  });
