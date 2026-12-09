import { expect, it } from 'bun:test';

import type { AssistantMessage, FetchFunction, Models } from '@earendil-works/pi-ai';
import { isRetryableAssistantError } from '@earendil-works/pi-ai/utils/retry';

import { guardStalls } from './stall-guard';

const QUIET = 30;
const encoder = new TextEncoder();

// Bun's fetch type carries `preconnect` as well.
const asFetch = (call: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) =>
  Object.assign(call, { preconnect: fetch.preconnect }) satisfies FetchFunction;

const respond = (chunks: string[], end: boolean) =>
  asFetch(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));

            if (end) controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
  );

const sentThrough = (base: FetchFunction) => {
  let sent: FetchFunction | undefined;

  const models = {
    streamSimple: (_model: unknown, _request: unknown, options?: { fetch?: FetchFunction }) => {
      sent = options?.fetch;
    },
  } as unknown as Models;

  guardStalls(models, QUIET).streamSimple(
    { api: 'anthropic-messages' } as never,
    { messages: [] },
    { fetch: base },
  );

  if (!sent) throw new Error('The request went out without a fetch.');

  return sent;
};

it('passes a stream that keeps arriving straight through', async () => {
  const response = await sentThrough(respond(['event: ping\n\n', 'data: {}\n\n'], true))(
    'https://example.com',
  );

  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  expect(await response.text()).toBe('event: ping\n\ndata: {}\n\n');
});

it('fails a body that goes quiet with a retryable timeout', async () => {
  const response = await sentThrough(respond(['event: ping\n\n'], false))('https://example.com');

  const error = await response.text().catch((error: unknown) => error);

  expect(error).toBeInstanceOf(Error);
  // The harness retries it like any other dropped connection.
  expect(
    isRetryableAssistantError({
      stopReason: 'error',
      errorMessage: (error as Error).message,
    } as AssistantMessage),
  ).toBe(true);
});

it('fails a request whose response never comes, and passes the abort on', async () => {
  let aborted = false;

  const hanging = asFetch(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;

          const reason: unknown = init.signal?.reason;

          reject(reason instanceof Error ? reason : new Error('Aborted'));
        });
      }),
  );

  await expect(sentThrough(hanging)('https://example.com')).rejects.toThrow('timed out');
  expect(aborted).toBe(true);
});

it("guards the APIs that send through a fetch and leaves Google's alone", () => {
  const seen: unknown[] = [];

  const models = {
    streamSimple: (_model: unknown, _request: unknown, options?: { fetch?: unknown }) => {
      seen.push(options?.fetch);
    },
  } as unknown as Models;

  const guarded = guardStalls(models);

  guarded.streamSimple({ api: 'anthropic-messages' } as never, { messages: [] }, {});
  guarded.streamSimple({ api: 'google-generative-ai' } as never, { messages: [] }, {});

  guarded.streamSimple({ api: 'anthropic-messages' } as never, { messages: [] }, {});

  expect(typeof seen[0]).toBe('function');
  expect(seen[1]).toBeUndefined();
  // The same fetch every time, so a provider can keep its client.
  expect(seen[2]).toBe(seen[0]);
});
