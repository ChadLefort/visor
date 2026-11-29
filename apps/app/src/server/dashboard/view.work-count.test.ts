import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { loadConfig } from '~/server/runtime/config.fixture';
import { openCountedApplication, seedChats } from '~/server/work-count.fixture';
import type { CountedApplication } from '~/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const open = async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  return counted;
};

const readDashboard = ({ request }: CountedApplication) => request('GET', '/api/dashboard');

// Past every window a read may reuse an earlier one in, as the stream's periodic reread finds it.
const fullReread = async (counted: CountedApplication) => {
  setSystemTime(new Date(Date.now() + 60_000));

  return counted.work(() => readDashboard(counted));
};

const archive = async (counted: CountedApplication, keys: string[]) => {
  for (const key of keys) {
    expect(
      (await counted.request('POST', '/api/conversations/archive', { key, archived: true })).status,
    ).toBe(200);
  }
};

it('reads no conversation again while nothing has changed', async () => {
  const counted = await open();

  await seedChats(counted, 4);
  await readDashboard(counted);

  const { result, work } = await counted.work(() => readDashboard(counted));

  expect(result.status).toBe(200);
  expect(work.scans).toBe(0);
  expect(work.spawned).toEqual([]);
});

it('reads only the chat that changed since the last read', async () => {
  const counted = await open();
  const [changed] = await seedChats(counted, 4);

  await readDashboard(counted);

  expect(
    (await counted.request('POST', `/api/tickets/${changed}/title`, { title: 'Renamed' })).status,
  ).toBe(200);

  const { work } = await counted.work(() => readDashboard(counted));

  expect(work.storage.scanTasks).toBe(1);
  expect(work.spawned).toEqual([]);
});

// Finding: a full reread, which the dashboard's stream makes every five seconds, reads every
// archived chat's runs and transcript again, so it costs more with every chat ever made.
it('does not read archived chats again on a full reread', async () => {
  const counted = await open();
  const [, , ...first] = await seedChats(counted, 4);

  await archive(counted, first);
  await readDashboard(counted);

  const few = await fullReread(counted);

  await archive(counted, await seedChats(counted, 6));
  await readDashboard(counted);

  const many = await fullReread(counted);

  expect(many.work.scans).toBe(few.work.scans);
});

// Finding: the dashboard carries every archived chat whole, so each live event sends them all.
it('carries no more for more archived chats than their count', async () => {
  const counted = await open();
  const [, , ...first] = await seedChats(counted, 4);

  await archive(counted, first);

  const few = await readDashboard(counted);

  await archive(counted, await seedChats(counted, 6));

  const many = await readDashboard(counted);

  // A count of archived chats may grow by a digit; a chat is several hundred bytes.
  expect(many.bytes - few.bytes).toBeLessThan(100);
});
