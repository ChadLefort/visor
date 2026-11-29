import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import { BoundedBodyError, readBounded } from '@visor/shared/bounded-body';
import { imageType } from '@visor/shared/images/local-images';
import { contains } from '@visor/shared/paths.node';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type * as z from 'zod';

const MAX_BODY_BYTES = 65_536;

export const BODY_TIMEOUT = 'Request body took too long.';

/**
 * How long a body of up to `limit` bytes may take to arrive: 10 seconds, plus its limit at about
 * 1 Mbit/s. A stalled body then gives its admission slot back, and the largest upload (35 MB of
 * base64) still has over four minutes.
 */
export const bodyDeadline = (limit: number) => 10_000 + Math.ceil(limit / 128);

/**
 * `instances` are the others whose installed app shows this one inside it, and the other way round.
 * `reports` is the one origin Sentry's error reports go to, while they're on.
 */
export const securityHeaders = (
  nonce?: string,
  instances: readonly string[] = [],
  reports?: string,
) => ({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${nonce ? ` 'nonce-${nonce}'` : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'${reports ? ` ${reports}` : ''}; frame-src ${["'self'", ...instances].join(' ')}; frame-ancestors ${instances.length ? instances.join(' ') : "'none'"}; base-uri 'none'; form-action 'self'`,
});

/** Adds the page's security headers to a route's own; a route with its own policy keeps it. */
export const pageHeaders = (
  source: Headers,
  nonce: string,
  instances: readonly string[],
  reports?: string,
) => {
  const headers = new Headers(source);

  // Artifacts are sandboxed pages the app frames, with a stricter policy of their own.
  for (const [name, value] of Object.entries(securityHeaders(nonce, instances, reports)))
    if (name !== 'Content-Security-Policy' || !headers.has(name)) headers.set(name, value);

  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');

  return headers;
};

export const json = (status: number, value: unknown, extra?: HeadersInit) => {
  const headers = new Headers(extra);

  for (const [name, value] of Object.entries(securityHeaders())) headers.set(name, value);

  headers.set('Cache-Control', 'no-store');

  return Response.json(value, { status, headers });
};

// Real paths, so a link inside the folder can't lead out of it.
const outside = async (path: string, within: string) =>
  !contains(await realpath(within).catch(() => within), await realpath(path).catch(() => path));

/** A picture on this Mac that a reply shows by its path, up to 10 MB, inside `within` if given. */
export const localImage = async (path: string, within?: string) => {
  const type = imageType(path);
  const file = Bun.file(path);

  if (
    !type ||
    !isAbsolute(path) ||
    (within !== undefined && (await outside(path, within))) ||
    !(await file.exists()) ||
    file.size > 10 * 1024 * 1024
  )
    return json(404, { error: 'That picture isn’t on this Mac.' });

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

const parseBody = (data: Uint8Array): Record<string, unknown> => {
  let value: unknown;

  try {
    value = JSON.parse(new TextDecoder().decode(data) || '{}');
  } catch {
    throw new RequestError('invalid-request', 'Expected valid JSON.');
  }

  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new RequestError('invalid-request', 'Expected a JSON object.');

  return value as Record<string, unknown>;
};

/**
 * A request's bytes, up to `limit`. A body that's still arriving at `deadline` is cancelled and
 * refused, as is one past the limit or one whose request is aborted.
 */
export const readBodyBytes = (
  request: Request,
  limit = MAX_BODY_BYTES,
  deadline = bodyDeadline(limit),
): Promise<Uint8Array> =>
  readBounded(request.body, { limit, deadline, signal: request.signal }).catch((error: unknown) => {
    if (!(error instanceof BoundedBodyError)) throw error;

    if (error.reason === 'timeout') throw new RequestError('body-timeout', BODY_TIMEOUT);

    if (error.reason === 'too-large')
      throw new RequestError('invalid-request', 'Request is too large.');

    throw new Error('Request cancelled.');
  });

/** A request's JSON object, unchecked: for a route that checks it later, like after sign-in. */
export const readBody = async (
  request: Request,
  limit = MAX_BODY_BYTES,
  deadline = bodyDeadline(limit),
): Promise<Record<string, unknown>> => parseBody(await readBodyBytes(request, limit, deadline));

/** A request's JSON object, checked against its schema; see `parseRequest` for `message`. */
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

/** A stream's bytes as server-sent events, kept out of proxies' buffers and caches. */
export const eventStreamResponse = (body: ReadableStream<Uint8Array>) =>
  new Response(body, { headers: EVENT_STREAM_HEADERS });

/**
 * Server-sent events. `open` starts sending and returns what stops it, which a client going away
 * calls too. Past `backlog` bytes unread, the stream stops asking for more.
 */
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

/**
 * A ping that keeps a quiet stream open and tells the page it's still alive. Bun, and so the LAN
 * sharing proxy, drops a request that sends nothing for 10 seconds, so it comes well before that.
 */
export const HEARTBEAT_MS = 5_000;

const encoder = new TextEncoder();

export type StreamHooks = {
  streams: Set<() => void>;
  authorized: () => Promise<boolean>;
  finish?: () => void;
  /** How often the session is checked, `HEARTBEAT_MS` unless a test needs it sooner. */
  heartbeat?: number;
};

/**
 * Ties a stream to the session that opened it: sign-out, the request going away or the session
 * expiring ends it, and `end` runs once when it does. `beat` runs on each check the session passes.
 */
export const ownStream = (
  request: Request,
  { streams, authorized, finish, heartbeat = HEARTBEAT_MS }: StreamHooks,
  end: () => void,
  beat?: () => void,
) => {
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

  const check = setInterval(async () => {
    if (closed) return;

    // An unreadable session closes the stream rather than extending access.
    if (!(await authorized().catch(() => false))) close();
    else if (!closed) beat?.();
  }, heartbeat);

  streams.add(close);
  request.signal.addEventListener('abort', close, { once: true });

  return { close, closed: () => closed };
};

export type OwnedEvents = {
  /** Sends one event; one that would put the unread backlog past its limit ends the stream. */
  send: (event: string, data: string) => void;
  /** Sends text as it is, like a ping. */
  write: (text: string) => void;
  close: () => void;
};

type OwnedOptions = {
  /** Bytes a slow client may leave unread before the stream ends and it starts over. */
  backlog: number;
  /** What the heartbeat sends; a comment unless the page listens for a named event. */
  ping?: string;
  /** A named ping sent in place of `ping` on every `every`th beat, for a page that listens for it. */
  namedPing?: { text: string; every: number };
};

/**
 * An owner's server-sent events, ended as `ownStream` ends them or past `backlog` bytes unread.
 * `open` starts the source and returns what stops it.
 */
export const ownedEventStream = (
  request: Request,
  hooks: StreamHooks,
  { backlog, ping = ': ping\n\n', namedPing }: OwnedOptions,
  open: (events: OwnedEvents) => () => void,
) =>
  eventStream(backlog, (controller) => {
    let stop: (() => void) | undefined;
    let beats = 0;

    const write = (text: string) => {
      if (owned.closed()) return;

      const chunk = encoder.encode(text);
      const queued = backlog - (controller.desiredSize ?? backlog);

      if (queued > 0 && queued + chunk.byteLength > backlog) owned.close();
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
          // Already closed if the client's the one that went away.
        }
      },
      () => {
        beats++;
        write(namedPing && beats % namedPing.every === 0 ? namedPing.text : ping);
      },
    );

    const stopSource = open({
      send: (event, data) => write(`event: ${event}\ndata: ${data}\n\n`),
      write,
      close: owned.close,
    });

    // A source can end before `open` returns, like a language server that can't start.
    if (owned.closed()) stopSource();
    else stop = stopSource;

    return owned.close;
  });
