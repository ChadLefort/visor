import { afterEach, expect, it } from 'bun:test';

import * as z from 'zod/mini';

import { send, sendJson } from './api';
import { read } from './read';

const realFetch = globalThis.fetch;

const trackedResponse = (cancelled: string[], label: string, status = 200) =>
  new Response(
    new ReadableStream({
      cancel: () => {
        cancelled.push(label);
      },
    }),
    { status, headers: { 'content-type': 'application/json' } },
  );

afterEach(() => {
  globalThis.fetch = realFetch;
});

it('cancels unread response bodies for void requests and failed reads', async () => {
  const cancelled: string[] = [];

  const queue = [
    trackedResponse(cancelled, 'send'),
    trackedResponse(cancelled, 'sendJson'),
    trackedResponse(cancelled, 'read-error', 503),
  ];

  globalThis.fetch = Object.assign(async () => queue.shift() ?? Response.json({ ok: true }), {
    preconnect: realFetch.preconnect,
  });

  await send('/api/frame/session', { method: 'DELETE' });
  await sendJson('/api/frame/brightness', { level: 50 });
  await expect(
    read('/api/frame/chat/1', z.object({ ok: z.boolean() }), new AbortController().signal),
  ).rejects.toThrow('Visor answered 503.');

  expect(cancelled).toEqual(['send', 'sendJson', 'read-error']);
});
