import { randomUUID } from 'node:crypto';

import type { AssistantMessage } from '@earendil-works/pi-ai';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { CALL_BYTES, PING, PING_MS } from './call';
import { stopAlone } from './stops-alone';

const AWAY_MS = 5 * 60_000;

const TOO_BIG = 'This chat is too big to send to your computer. Summarize it or start a new one.';

const TerminalSchema = z.object({
  type: z.enum(['done', 'error']),
  message: z.optional(
    z.custom<AssistantMessage>((value) => typeof value === 'object' && value !== null),
  ),
});

const finalMessageIn = (line: string) => {
  if (!line.startsWith('data: ')) return undefined;

  return TerminalSchema.safeParse(JSON.parse(line.slice(6))).data?.message;
};

export type SessionFacts = { chat?: string | undefined; fast: boolean };

type Waiting = {
  body: string;
  answering: boolean;
  gone: AbortSignal;
  pass: (text: string) => void;
  keep: (message: AssistantMessage) => void;
  end: () => void;
};

const encoder = new TextEncoder();

const linesOf = async function* (body: ReadableStream<Uint8Array>, gone: AbortSignal) {
  const reader = body.getReader();
  const decoder = new TextDecoder();

  const { promise: left, resolve: leave } = Promise.withResolvers<{
    done: true;
    value: undefined;
  }>();

  const stop = () => leave({ done: true, value: undefined });

  gone.addEventListener('abort', stop, { once: true });

  if (gone.aborted) stop();

  let rest = '';

  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), left]);

      if (done) return;

      const lines = `${rest}${decoder.decode(value, { stream: true })}`.split('\n');

      rest = lines.pop() ?? '';
      yield* lines;
    }
  } finally {
    gone.removeEventListener('abort', stop);
    reader.cancel().catch(() => {
      // oxlint-disable-next-line visor/comments -- cancel rejects when the connection is gone
      // The connection it came over is already gone.
    });
  }
};

const createPresence = (awayMs: number, left: () => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stay = () => clearTimeout(timer);

  const away = () => {
    stay();
    timer = setTimeout(left, awayMs);
    timer.unref();
  };

  away();

  return { stay, away };
};

const createWaiting = (pingMs: number, presence: ReturnType<typeof createPresence>) => {
  const calls = new Map<string, Waiting>();
  const listeners = new Set<() => void>();

  const hold = (id: string, body: string, keep: Waiting['keep']) => {
    const gone = new AbortController();
    let pings: ReturnType<typeof setInterval> | undefined;

    const settle = () => {
      clearInterval(pings);

      calls.delete(id);
      gone.abort();
    };

    return new ReadableStream<Uint8Array>({
      start: (controller) => {
        const pass = (text: string) => {
          if (!gone.signal.aborted) controller.enqueue(encoder.encode(text));
        };

        const end = () => {
          if (gone.signal.aborted) return;

          settle();
          controller.close();
        };

        pings = setInterval(() => pass(PING), pingMs);
        calls.set(id, { body, answering: false, gone: gone.signal, pass, keep, end });
        pass(PING);

        for (const tell of listeners) tell();
      },
      cancel: settle,
    });
  };

  const requireWaiting = (id: string) => {
    const call = calls.get(id);

    if (!call || call.answering) {
      throw new RequestError('not-found', 'No call waits for that any more.');
    }

    return call;
  };

  return {
    hold,
    waiting: () => [...calls].flatMap(([id, { answering }]) => (answering ? [] : [id])),
    read: (id: string) => requireWaiting(id).body,
    answer: async (id: string, body: ReadableStream<Uint8Array> | null) => {
      const call = requireWaiting(id);

      call.answering = true;

      try {
        for await (const line of body ? linesOf(body, call.gone) : []) {
          const message = finalMessageIn(line);

          if (message) call.keep(message);

          call.pass(`${line}\n`);
        }
      } catch {
        // Ending without a last event is what tells Pi the reply was cut off, so it tries again.
      } finally {
        call.end();
      }
    },
    watch: (listener: () => void) => {
      listeners.add(listener);
      presence.stay();

      if (calls.size) listener();

      return () => {
        listeners.delete(listener);

        if (!listeners.size) presence.away();
      };
    },
    endAll: () => {
      for (const { end } of calls.values()) end();
    },
  };
};

// oxlint-disable-next-line visor/comments -- how Pi's streamProxy sends a call
/**
 * The calls this VM's chats make to a model. Pi's `streamProxy` posts each one here, on this VM's
 * own loopback address, and it waits until the owner's computer fetches it and streams the reply in,
 * for as long as this Visor runs. `left` is called once the owner's computer was gone for `awayMs`.
 */
export const createModelCalls = ({ pingMs = PING_MS, awayMs = AWAY_MS, left = stopAlone } = {}) => {
  const token = randomUUID();
  const begun = new Map<string, { facts: SessionFacts; message?: AssistantMessage }>();
  const presence = createPresence(awayMs, left);
  const { hold, endAll, ...waiting } = createWaiting(pingMs, presence);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    maxRequestBodySize: 2 * CALL_BYTES,
    fetch: async (request) => {
      const id = /^\/([\w-]+)\/api\/stream$/.exec(new URL(request.url).pathname)?.[1] ?? '';
      const known = begun.get(id);

      if (!known || request.headers.get('authorization') !== `Bearer ${token}`) {
        return Response.json({ error: 'No call was announced.' }, { status: 401 });
      }

      const call = await request.arrayBuffer();

      if (call.byteLength > CALL_BYTES) return Response.json({ error: TOO_BIG }, { status: 413 });

      const body = `${JSON.stringify(known.facts).slice(0, -1)},"call":${new TextDecoder().decode(call)}}`;

      const held = hold(id, body, (message) => {
        known.message = message;
      });

      return new Response(held, { headers: { 'Content-Type': 'text/event-stream' } });
    },
  });

  return {
    ...waiting,
    begin: (facts: SessionFacts) => {
      const id = randomUUID();

      begun.set(id, { facts });

      return {
        authToken: token,
        proxyUrl: `${server.url.origin}/${id}`,
        message: () => begun.get(id)?.message,
        end: () => void begun.delete(id),
      };
    },
    close: async () => {
      presence.stay();
      endAll();
      await server.stop(true);
    },
  };
};

export type ModelCalls = ReturnType<typeof createModelCalls>;
