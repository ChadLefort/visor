import { afterEach, expect, it, vi } from 'bun:test';

import { requestUsage } from './client';
import type { UsageChannel } from './client';

type Offer = { respond: (result: unknown) => boolean; signal: AbortSignal; providerId: string };

const scope = { session: {}, sessionId: 'session', providerId: 'openai-codex', refresh: true };

const bus = (answer?: (offer: Offer) => void) => ({
  emit: (_channel: UsageChannel, data: unknown) => answer?.(data as Offer),
});

const open = () => new AbortController().signal;

afterEach(() => vi.useRealTimers());

it('waits for the answer pi-usage offers while the request is sent', async () => {
  const ready = { status: 'ready', providerId: 'openai-codex' };
  const sent: unknown[] = [];

  const answer = await requestUsage(
    {
      emit: (channel, data) => {
        sent.push(channel, data);
        (data as Offer).respond(Promise.resolve(ready));
      },
    },
    'usage:query:v1',
    scope,
    open(),
  );

  expect(answer).toBe(ready);
  expect(sent[0]).toBe('usage:query:v1');
  expect(sent[1]).toMatchObject({ ...scope, signal: expect.any(AbortSignal) });
});

it('finds no service when nothing offers an answer, or one only offers late', async () => {
  let late: Offer | undefined;

  expect(await requestUsage(bus(), 'usage:query:v1', scope, open())).toEqual({
    status: 'unavailable',
    reason: 'no-service',
  });

  const answer = await requestUsage(
    bus((offer) => {
      late = offer;
    }),
    'usage:query:v1',
    scope,
    open(),
  );

  expect(answer).toMatchObject({ reason: 'no-service' });
  expect(late?.respond({ status: 'ready' })).toBe(false);
});

it('takes only the first offer, and reads a rejection or a throwing listener as a protocol error', async () => {
  let second: boolean | undefined;

  const first = await requestUsage(
    bus((offer) => {
      offer.respond({ status: 'ready', n: 1 });
      second = offer.respond({ status: 'ready', n: 2 });
    }),
    'usage:query:v1',
    scope,
    open(),
  );

  expect(first).toEqual({ status: 'ready', n: 1 });
  expect(second).toBe(false);

  const rejected = await requestUsage(
    bus((offer) => offer.respond(Promise.reject(new Error('secret')))),
    'usage:query:v1',
    scope,
    open(),
  );

  expect(rejected).toEqual({ status: 'unavailable', reason: 'protocol-error' });

  const thrown = await requestUsage(
    {
      emit: () => {
        throw new Error('broken');
      },
    },
    'usage:capabilities:v1',
    scope,
    open(),
  );

  expect(thrown).toMatchObject({ reason: 'protocol-error' });
});

it('cancels with its caller and times out, ending the service work either way', async () => {
  const aborted = new AbortController();

  aborted.abort();
  expect(await requestUsage(bus(), 'usage:query:v1', scope, aborted.signal)).toMatchObject({
    reason: 'cancelled',
  });

  let work: AbortSignal | undefined;
  const caller = new AbortController();

  const cancelled = requestUsage(
    bus((offer) => {
      work = offer.signal;
      offer.respond(new Promise(() => {}));
    }),
    'usage:query:v1',
    scope,
    caller.signal,
  );

  caller.abort();
  expect(await cancelled).toMatchObject({ reason: 'cancelled' });
  expect(work?.aborted).toBe(true);

  vi.useFakeTimers();

  const slow = requestUsage(
    bus((offer) => offer.respond(new Promise(() => {}))),
    'usage:query:v1',
    scope,
    open(),
  );

  vi.advanceTimersByTime(15_000);
  expect(await slow).toMatchObject({ reason: 'timeout' });
});
