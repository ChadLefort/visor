import { expect, test } from 'bun:test';

import { createWorker } from '../background/worker';
import { chromeFixture } from '../testing/chrome.fixture';

const connect = () => ({
  action: 'connect',
  tabId: 1,
  origin: 'http://localhost:3141',
  key: 'chat:1',
});

test('disconnect wins over a pending session write and cannot restore that binding on restart', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  expect((await worker.handle(connect(), f.popup)).ok).toBe(true);

  const set = f.api.storage.session.set.bind(f.api.storage.session);
  const paused = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<void>();

  f.api.storage.session.set = async (values: Record<string, unknown>) => {
    paused.resolve();
    await pending.promise;
    await set(values);
  };

  const picking = worker.handle({ action: 'pick', tabId: 1 }, f.popup);

  await paused.promise;

  const disconnecting = worker.handle({ action: 'disconnect', tabId: 1 }, f.popup);

  pending.resolve();
  expect((await picking).ok).toBe(false);
  expect((await disconnecting).ok).toBe(true);
  expect(f.stored).toEqual({});

  const restarted = createWorker(f.api, f.fetcher);

  expect(await restarted.handle({ action: 'status', tabId: 1 }, f.popup)).toMatchObject({
    ok: true,
    state: { binding: null },
  });
});

test('a re-pair during conversation discovery prevents the old connect from binding', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);
  const paused = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<void>();

  f.state.onFetch = async (url) => {
    if (!url.pathname.endsWith('/conversations')) return undefined;

    paused.resolve();
    await pending.promise;

    return undefined;
  };

  const connecting = worker.handle(connect(), f.popup);

  await paused.promise;
  expect((await worker.handle({ action: 'pair', code: f.code }, f.popup)).ok).toBe(true);
  pending.resolve();
  expect((await connecting).ok).toBe(false);
  expect(f.stored).toEqual({});
  expect(await worker.handle({ action: 'status', tabId: 1 }, f.popup)).toMatchObject({
    ok: true,
    state: { binding: null },
  });
});

test('picker cancellation still runs when session storage fails', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  expect((await worker.handle(connect(), f.popup)).ok).toBe(true);
  expect((await worker.handle({ action: 'pick', tabId: 1 }, f.popup)).ok).toBe(true);
  f.api.storage.session.set = async () => {
    throw new Error('Storage failed');
  };
  expect((await worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
  expect(f.state.cancelCount).toBe(1);
});
