import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import { LINK_CHANGED_PATH, LINK_LINE_PATH, LINK_NOW_PATH } from '@visor/shared/link/link';
import type { LinkedItem } from '@visor/shared/link/link';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { listenToNeeds } from '~/server/needs/needs-stream.fixture';
import { needsDependencies } from '~/server/needs/needs.fixture';
import { createNeedsRoutes } from '~/server/needs/route';
import { createNeeds } from '~/server/needs/service';

import { closeLinked, imacUrl, linkedTrio, macbookUrl, towerUrl } from './link-network.fixture';
import type { LinkedNode } from './link-network.fixture';

const finished: LinkedItem = {
  key: 'chat-1',
  summary: 'Release notes',
  kind: 'chat',
  status: 'waiting',
  unseenCompletion: true,
  completion: 'answer-1',
  updatedAt: '2026-10-29T12:00:00Z',
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  closeLinked();
  vi.useRealTimers();
});

const settle = async () => {
  for (let turn = 0; turn < 500; turn += 1) await Promise.resolve();
};

const calls = (node: LinkedNode, path: string) =>
  node.received.filter(({ input }) => new URL(input).pathname === path).length;

const followNeeds = async ({ service }: LinkedNode) => {
  const needs = createNeeds(needsDependencies({ linked: service.linkedNow }));

  const { request } = mountRoutes(
    '/api',
    createNeedsRoutes(needs, {
      commits: service.linkedChanges,
      wake: () => () => {},
      watch: service.watchLinked,
      streams: new Set(),
      reads: new Set(),
      authenticated: async () => true,
      finish: () => undefined,
    }),
  );

  const stream = listenToNeeds(await request('/api/needs/events?timeZone=UTC'));

  return {
    rows: async () => (await stream.needs())?.rows.map(({ id }) => id),
    close: stream.cancel,
  };
};

const change = (node: LinkedNode, items: LinkedItem[]) => {
  node.items = items;
  node.service.sharedChanged();
};

test("an item cleared on a linked instance leaves this one's Needs you stream with no timer firing", async () => {
  const { tower, macbook } = await linkedTrio();

  tower.items = [finished];

  const stream = await followNeeds(macbook);

  expect(await stream.rows()).toEqual([`${towerUrl}:chat-1`]);

  change(tower, []);

  expect(await stream.rows()).toEqual([]);
  await stream.close();
});

test('a burst of changes tells each instance at most once per rest, and ends on the last', async () => {
  const { tower, macbook } = await linkedTrio();

  tower.items = [finished];
  macbook.service.watchLinked(() => {});
  await macbook.service.linkedNow();

  for (let step = 1; step <= 100; step += 1) {
    change(tower, [{ ...finished, summary: `Step ${step}` }]);
    await settle();
  }

  expect(calls(macbook, LINK_CHANGED_PATH)).toBe(1);

  vi.advanceTimersByTime(1000);
  await settle();
  expect(calls(macbook, LINK_CHANGED_PATH)).toBe(2);
  expect((await macbook.service.linkedNow())[0]?.items[0]?.summary).toBe('Step 100');
});

test('a commit that changes nothing shared sends nothing, nor does a change nobody read since the last', async () => {
  const { tower, macbook } = await linkedTrio();

  tower.items = [finished];
  await macbook.service.linkedNow();
  tower.service.sharedChanged();
  await settle();
  expect(calls(macbook, LINK_CHANGED_PATH)).toBe(0);

  for (const summary of ['One', 'Two', 'Three']) {
    vi.advanceTimersByTime(1000);
    change(tower, [{ ...finished, summary }]);
    await settle();
  }

  expect(calls(macbook, LINK_CHANGED_PATH)).toBe(1);
  expect((await macbook.service.linkedNow())[0]?.items[0]?.summary).toBe('Three');
});

test("one that hangs holds up neither telling the others nor this instance's list", async () => {
  const { tower, macbook, imac } = await linkedTrio();

  tower.items = [finished];
  imac.items = [{ ...finished, key: 'chat-2' }];
  await imac.service.linkedNow();

  const stream = await followNeeds(macbook);

  expect(await stream.rows()).toHaveLength(2);
  imac.hold = new Promise(() => {});
  change(tower, []);

  expect(await stream.rows()).toEqual([`${imacUrl}:chat-2`]);
  await stream.close();
});

test('one that was away is read again as soon as it calls', async () => {
  const { tower, macbook } = await linkedTrio();

  tower.items = [finished];
  tower.online = false;

  const stream = await followNeeds(macbook);

  expect(await stream.rows()).toEqual([]);

  tower.online = true;
  await tower.service.linkedNow();

  expect(await stream.rows()).toEqual([`${towerUrl}:chat-1`]);
  await stream.close();
});

test('one on an older Visor is read again once its answer is old, and telling it changes nothing', async () => {
  const { tower, macbook, advance } = await linkedTrio();

  macbook.older = true;
  macbook.items = [finished];
  await tower.service.linkedNow();
  await macbook.service.linkedNow();
  change(tower, [finished]);
  await settle();
  expect(calls(macbook, LINK_CHANGED_PATH)).toBe(1);

  macbook.items = [];
  expect((await tower.service.linkedNow())[0]?.items).toHaveLength(1);

  const asked = calls(macbook, LINK_NOW_PATH);

  advance(30_000);
  expect((await tower.service.linkedNow())[0]?.items).toEqual([]);
  expect(calls(macbook, LINK_NOW_PATH)).toBe(asked + 1);
});

test('one that opens its line is read again while someone follows, since a restart forgets whom it was to tell', async () => {
  const { tower, macbook } = await linkedTrio();
  const stop = tower.service.watchLinked(() => undefined);

  await tower.service.linkedNow();
  await settle();

  const read = calls(macbook, LINK_NOW_PATH);
  const closing = new AbortController();

  tower.service.openLine(
    { url: macbookUrl, name: 'MacBook', key: '' },
    new Request(`${towerUrl}${LINK_LINE_PATH}`, { method: 'POST', signal: closing.signal }),
    { streams: new Set() },
  );
  await settle();
  expect(calls(macbook, LINK_NOW_PATH)).toBe(read + 1);
  closing.abort();
  stop();
});
