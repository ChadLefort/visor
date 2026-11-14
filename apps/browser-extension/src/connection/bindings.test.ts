import { expect, test } from 'bun:test';

import { chromeFixture } from '../testing/chrome.fixture';
import { createWorker } from '../worker';

const connect = (receiverId: string) => ({
  action: 'connect',
  tabId: 1,
  origin: 'http://localhost:3141',
  key: 'chat:1',
  receiverId,
});

test('disconnect wins over a pending session write and cannot restore that binding on restart', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  expect((await worker.handle(connect(f.receiverId), f.popup)).ok).toBe(true);

  const set = f.api.storage.session.set.bind(f.api.storage.session);
  let release = () => {};
  let reached = () => {};

  const paused = new Promise<void>((resolve) => {
    reached = resolve;
  });

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  f.api.storage.session.set = async (values: Record<string, unknown>) => {
    reached();
    await pending;
    await set(values);
  };

  const picking = worker.handle({ action: 'pick', tabId: 1 }, f.popup);

  await paused;

  const disconnecting = worker.handle({ action: 'disconnect', tabId: 1 }, f.popup);

  release();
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
  let release = () => {};
  let reached = () => {};

  const paused = new Promise<void>((resolve) => {
    reached = resolve;
  });

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  f.state.onFetch = async (url) => {
    if (!url.pathname.endsWith('/conversations')) return undefined;

    reached();
    await pending;

    return undefined;
  };

  const connecting = worker.handle(connect(f.receiverId), f.popup);

  await paused;
  expect((await worker.handle({ action: 'pair', code: f.code }, f.popup)).ok).toBe(true);
  release();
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

  expect((await worker.handle(connect(f.receiverId), f.popup)).ok).toBe(true);
  expect((await worker.handle({ action: 'pick', tabId: 1 }, f.popup)).ok).toBe(true);
  f.api.storage.session.set = async () => {
    throw new Error('Storage failed');
  };
  expect((await worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
  expect(f.state.cancelCount).toBe(1);
});
