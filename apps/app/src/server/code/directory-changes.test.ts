import { afterEach, beforeEach, expect, it, vi } from 'bun:test';

import type { WatchEvent } from '@ff-labs/fff-bun';
import type { CodeChanges } from '@visor/shared/code/code';

import { createChangeHub } from './directory-changes';

const hubs: ReturnType<typeof createChangeHub>[] = [];

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  for (const hub of hubs.splice(0)) hub.end();

  vi.useRealTimers();
});

const event = (kind: WatchEvent['kind'], path: string, from?: string): WatchEvent => ({
  kind,
  path: `/repo/${path}`,
  ...(from ? { from: `/repo/${from}` } : {}),
});

const setup = (start: string[] = ['a.ts', 'b.ts']) => {
  const listing = { files: start, reads: 0 };

  const hub = createChangeHub('/repo', () => {
    listing.reads += 1;

    return listing.files;
  });

  hubs.push(hub);

  const heard: CodeChanges[] = [];
  const listen = () => hub.watch({ change: (changes) => heard.push(changes), ended: () => {} });

  return { hub, listing, heard, listen };
};

const GATHERED_MS = 350;

it('costs nothing with nobody listening', () => {
  const { hub, listing } = setup();

  hub.note([event('modified', 'a.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(listing.reads).toBe(0);
});

it('gathers a burst of writes into one look', () => {
  const { hub, heard, listen } = setup();

  listen();

  for (let write = 0; write < 5; write += 1) {
    hub.note([event('modified', 'a.ts')]);
    vi.advanceTimersByTime(20);
  }

  hub.note([event('modified', 'b.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard).toEqual([{ changed: ['a.ts', 'b.ts'], removed: [] }]);
});

it('shows a steady run of writes while it goes on, rather than once it stops', () => {
  const { hub, heard, listen } = setup();

  listen();

  for (let write = 0; write < 8; write += 1) {
    hub.note([event('modified', 'a.ts')]);
    vi.advanceTimersByTime(100);
  }

  expect(heard.length).toBeGreaterThanOrEqual(2);
});

it('lists the files again only when some may have come or gone', () => {
  const { hub, heard, listing, listen } = setup();

  listen();
  hub.note([event('modified', 'a.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard).toEqual([{ changed: ['a.ts'], removed: [] }]);
  expect(listing.reads).toBe(1);

  listing.files = ['a.ts', 'b.ts', 'c.ts'];
  hub.note([event('modified', 'c.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard.at(-1)).toEqual({ changed: ['c.ts'], removed: [] });
  expect(listing.reads).toBe(2);
});

it('only passes on what the index lists', () => {
  const { hub, heard, listen } = setup();

  listen();
  hub.note([event('modified', 'a.ts'), event('modified', '.env'), event('removed', 'never.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard).toEqual([{ changed: ['a.ts'], removed: [] }]);
});

it('goes by the list from before for what’s gone, and not if it came straight back', () => {
  const { hub, heard, listing, listen } = setup();

  listen();
  listing.files = ['a.ts'];
  hub.note([event('removed', 'b.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard).toEqual([{ changed: [], removed: ['b.ts'] }]);

  heard.length = 0;
  hub.note([event('removed', 'a.ts'), event('created', 'a.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard).toEqual([{ changed: ['a.ts'], removed: [] }]);
});

it('takes a rename as one going and one arriving', () => {
  const { hub, heard, listing, listen } = setup();

  listen();
  listing.files = ['a.ts', 'c.ts'];
  hub.note([event('renamed', 'c.ts', 'b.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard).toEqual([{ changed: ['c.ts'], removed: ['b.ts'] }]);
});

it('says to look again when the watcher lost track, or too much changed to list', () => {
  const many = Array.from({ length: 300 }, (_, index) => `f${index}.ts`);
  const { hub, heard, listen } = setup(many);

  listen();
  hub.note([event('rescan', '')]);
  vi.advanceTimersByTime(GATHERED_MS);
  hub.note(many.map((path) => event('modified', path)));
  vi.advanceTimersByTime(GATHERED_MS);

  const lookAgain: CodeChanges = { changed: [], removed: [], rescan: true };

  expect(heard).toEqual([lookAgain, lookAgain]);
});

it('tells listeners when it ends, and stops telling one that’s left', () => {
  const { hub, heard } = setup();
  let ended = 0;

  const stop = hub.watch({ change: (changes) => heard.push(changes), ended: () => (ended += 1) });

  hub.watch({ change: () => {}, ended: () => (ended += 1) });
  stop();
  hub.note([event('modified', 'a.ts')]);
  vi.advanceTimersByTime(GATHERED_MS);
  expect(heard).toEqual([]);

  hub.end();
  expect(ended).toBe(1);
});
