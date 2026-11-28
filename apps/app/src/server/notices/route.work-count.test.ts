import { afterEach, expect, it } from 'bun:test';

import { loadConfig } from '~/server/runtime/config.fixture';
import {
  type CountedApplication,
  openCountedApplication,
  seedChats,
} from '~/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const open = async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  return counted;
};

// The bell is on a page that has read the dashboard, as its stream does after every change.
const clearNotice = async (counted: CountedApplication, key: string) => {
  await counted.request('GET', '/api/dashboard');

  return counted.work(() =>
    counted.request('POST', '/api/notifications/clear', { ids: [`done:${key}`] }),
  );
};

// Which notices still exist comes from the dashboard read, which reuses the tickets that haven't
// changed since, so the bell's button doesn't slow with every chat ever made.
it('clears a notice with the same reads however many chats there are', async () => {
  const counted = await open();
  const [key] = await seedChats(counted, 2);
  const few = await clearNotice(counted, key);

  await seedChats(counted, 6);

  const many = await clearNotice(counted, key);

  expect(few.result.status).toBe(200);
  expect(many.work.scans).toBe(few.work.scans);
});

it('restores a Needs you row without reading a conversation or starting a program', async () => {
  const counted = await open();
  const [key] = await seedChats(counted, 2);

  const { result, work } = await counted.work(() =>
    counted.request('POST', '/api/needs/dismissals', { remove: [`reply:${key}`] }),
  );

  expect(result.status).toBe(200);
  expect(work.scans).toBe(0);
  expect(work.spawned).toEqual([]);
});

it('snoozes a chat with the same reads and answer however many chats there are', async () => {
  const counted = await open();
  const [key] = await seedChats(counted, 2);

  const snooze = () =>
    counted.work(() =>
      counted.request('POST', '/api/conversations/snooze', {
        key,
        until: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    );

  const few = await snooze();

  await seedChats(counted, 6);

  const many = await snooze();

  expect(few.result.status).toBe(200);
  expect(many.work.reads).toBe(few.work.reads);
  expect(many.result.bytes).toBe(few.result.bytes);
});
