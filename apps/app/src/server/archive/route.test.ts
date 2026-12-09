import { afterEach, expect, it, setSystemTime } from 'bun:test';

import type { ArchivedPage } from '@visor/shared/chats/archive';
import { TicketSchema } from '@visor/shared/chats/ticket';
import { DashboardSchema } from '@visor/shared/home/dashboard';
import * as z from 'zod/mini';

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

const ArchivedPageSchema: z.ZodMiniType<ArchivedPage> = z.strictObject({
  items: z.array(TicketSchema),
  total: z.int(),
  next: z.optional(z.string()),
});

const page = async ({ request }: CountedApplication, query: string) => {
  const response = await request('GET', `/api/conversations/archived?${query}`);

  expect(response.status).toBe(200);

  return z.parse(ArchivedPageSchema, JSON.parse(response.text));
};

const keysOf = (read: ArchivedPage) => read.items.map((item) => item.key);

// Each archived a second after the one before, so the newest is the last.
const archiveInOrder = async (counted: CountedApplication, keys: string[]) => {
  const start = Date.parse('2026-11-01T09:00:00.000Z');

  for (const [index, key] of keys.entries()) {
    setSystemTime(new Date(start + index * 1000));
    expect(
      (await counted.request('POST', '/api/conversations/archive', { key, archived: true })).status,
    ).toBe(200);
  }

  setSystemTime();
};

it('pages archived chats newest first, finds them by text or key, and leaves open ones out', async () => {
  const counted = await open();
  const [open1, ...archived] = await seedChats(counted, 6);

  if (!open1) throw new Error('No chats were made.');

  const [first, second, third, fourth, fifth] = archived;

  expect(
    (await counted.request('POST', `/api/tickets/${third}/title`, { title: 'Chamber lights' }))
      .status,
  ).toBe(200);
  await archiveInOrder(counted, archived);

  const one = await page(counted, 'limit=2');

  expect(keysOf(one)).toEqual([fifth, fourth]);
  expect(one.total).toBe(5);
  expect(one.items.every((item) => item.archivedAt)).toBe(true);

  const two = await page(counted, `limit=2&cursor=${encodeURIComponent(one.next ?? '')}`);

  expect(keysOf(two)).toEqual([third, second]);

  const three = await page(counted, `limit=2&cursor=${encodeURIComponent(two.next ?? '')}`);

  expect(keysOf(three)).toEqual([first]);
  expect(three.next).toBeUndefined();

  const found = await page(counted, 'q=chamber%20LIGHTS');

  expect(keysOf(found)).toEqual([third]);
  expect(found.total).toBe(1);
  expect(keysOf(await page(counted, `keys=${first}&keys=${fifth}&keys=${open1}`))).toEqual([
    fifth,
    first,
  ]);
  expect(keysOf(await page(counted, `keys=${second}`))).toEqual([second]);

  const dashboard = DashboardSchema.parse(
    JSON.parse((await counted.request('GET', '/api/dashboard')).text),
  );

  expect(dashboard.chats?.map((chat) => chat.key)).toEqual([open1]);
  expect(dashboard.archivedCount).toBe(5);
});

it('refuses a page out of range and a request without a session', async () => {
  const counted = await open();

  for (const query of ['limit=0', 'limit=201', 'limit=two', `q=${'a'.repeat(201)}`]) {
    expect((await counted.request('GET', `/api/conversations/archived?${query}`)).status).toBe(400);
  }

  expect(await counted.signedOut('GET', '/api/conversations/archived')).toBe(401);
});

it("says which conversations are still on the board, archived or not, and that a removed one isn't", async () => {
  const counted = await open();
  const [open1, archived, removed] = await seedChats(counted, 3);

  if (!open1 || !archived || !removed) throw new Error('No chats were made.');

  await archiveInOrder(counted, [archived]);
  await counted.app.chats.remove(removed);

  const asked = await counted.request(
    'GET',
    `/api/conversations/exist?keys=${open1}&keys=${archived}&keys=${removed}&keys=chat-never`,
  );

  expect(asked.status).toBe(200);
  expect(JSON.parse(asked.text)).toEqual({ keys: [open1, archived] });
  expect((await counted.request('GET', '/api/conversations/exist')).status).toBe(400);
  expect(await counted.signedOut('GET', `/api/conversations/exist?keys=${open1}`)).toBe(401);
});
