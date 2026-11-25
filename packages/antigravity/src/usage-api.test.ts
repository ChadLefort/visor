import { expect, test } from 'bun:test';

import { serveAntigravityUsage } from './usage-api';

// Pi's event bus, as far as a service uses it: one handler per channel.
const bus = () => {
  const handlers = new Map<string, (data: unknown) => void>();

  return {
    on: (channel: string, handler: (data: unknown) => void) => {
      handlers.set(channel, handler);

      return () => handlers.delete(channel);
    },
    emit: (channel: string, data: unknown) => handlers.get(channel)?.(data),
    serves: (channel: string) => handlers.has(channel),
  };
};

const request = (providerId?: string) => {
  const offers: Promise<unknown>[] = [];

  return {
    offers,
    data: {
      ...(providerId ? { providerId } : {}),
      signal: new AbortController().signal,
      respond: (result: Promise<unknown>) => offers.push(result) === 1,
    },
  };
};

test("another provider's usage is turned down at once, without starting Antigravity", async () => {
  const events = bus();

  serveAntigravityUsage(events);

  const codex = request('openai-codex');

  events.emit('antigravity:usage:query:v1', codex.data);

  expect(codex.offers).toHaveLength(1);
  expect(await codex.offers[0]).toEqual({
    status: 'unavailable',
    providerId: 'antigravity',
    reason: 'unsupported',
  });
});

test('a request that breaks the usage API contract gets no answer', () => {
  const events = bus();

  serveAntigravityUsage(events);
  events.emit('antigravity:usage:query:v1', { providerId: 'antigravity' });
  events.emit('antigravity:usage:query:v1', null);

  expect(events.serves('antigravity:usage:query:v1')).toBe(true);
});

test('stopping leaves the channel unanswered', () => {
  const events = bus();

  serveAntigravityUsage(events)();

  expect(events.serves('antigravity:usage:query:v1')).toBe(false);
});
