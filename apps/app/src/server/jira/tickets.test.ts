import { afterEach, expect, mock, spyOn, test, vi } from 'bun:test';

import { createTicketFinder } from './tickets';

const ISSUES = new Set(['TEST-412', 'TEST-398', 'GEL-77']);

afterEach(() => {
  vi.useRealTimers();
  mock.restore();
});

const finder = (
  exists = mock(async (key: string): Promise<boolean | undefined> => ISSUES.has(key)),
) => {
  // oxlint-disable-next-line visor/comments -- lru-cache behavior
  // lru-cache dates entries by performance.now, which fake timers leave alone.
  vi.useFakeTimers();
  spyOn(performance, 'now').mockImplementation(() => Date.now());

  const find = createTicketFinder({ keys: async () => ['TEST', 'GEL', 'CORE'], exists });

  return { find, exists, later: (ms: number) => vi.advanceTimersByTime(ms) };
};

test("links a key from the board's projects only if Jira has it", async () => {
  const { find } = finder();

  expect(await find('TEST-412-fix-checkout')).toBe('TEST-412');
  expect(await find('cache-thumbnails', 'TEST-398: Cache product thumbnails at the edge')).toBe(
    'TEST-398',
  );
  expect(await find('gel-77-offline-cart')).toBe('GEL-77');
  expect(await find('iso-dates', 'Handle ISO-8601 dates in the order export')).toBeUndefined();
  expect(await find('release/TEST-2026-11')).toBeUndefined();
  expect(await find('fix-typo-in-footer')).toBeUndefined();
  // Lowercase only counts at the start of a branch, and never in a title.
  expect(await find('fix-flaky-test-412')).toBeUndefined();
  expect(await find('fix', 'Fix test-412 again')).toBeUndefined();
});

test('a key Jira lacks gives way to the next one, in the branch then the title', async () => {
  const { find } = finder();

  expect(await find('release/TEST-2026-TEST-412', 'GEL-77')).toBe('TEST-412');
  expect(await find('release/TEST-2026', 'GEL-77: Offline cart')).toBe('GEL-77');
});

test('what Jira said is remembered for an hour', async () => {
  const { find, exists, later } = finder();

  await find('TEST-2026');
  await find('TEST-2026');
  expect(exists).toHaveBeenCalledTimes(1);

  later(60 * 60_000 + 1);
  await find('TEST-2026');
  expect(exists).toHaveBeenCalledTimes(2);
});

test("a key stands when there's no Jira to ask", async () => {
  const { find } = finder(mock(async (_key: string): Promise<boolean | undefined> => undefined));

  expect(await find('TEST-2026')).toBe('TEST-2026');
});

test("a Jira that fails links nothing, and isn't asked again for a minute", async () => {
  const exists = mock(async (_key: string): Promise<boolean | undefined> => {
    throw new Error('offline');
  });

  const { find, later } = finder(exists);

  expect(await find('TEST-412-fix-checkout')).toBeUndefined();
  expect(await find('TEST-412-fix-checkout')).toBeUndefined();
  expect(exists).toHaveBeenCalledTimes(1);

  later(60_000 + 1);
  await find('TEST-412-fix-checkout');
  expect(exists).toHaveBeenCalledTimes(2);
});

test('branches naming the same key share one question to Jira', async () => {
  const answer = Promise.withResolvers<boolean | undefined>();
  const exists = mock((_key: string) => answer.promise);
  const { find } = finder(exists);
  const both = Promise.all([find('TEST-412-one'), find('test-412-two')]);

  answer.resolve(true);
  expect(await both).toEqual(['TEST-412', 'TEST-412']);
  expect(exists).toHaveBeenCalledTimes(1);
});

test('nothing links without projects', async () => {
  const find = createTicketFinder({ keys: async () => [], exists: async () => true });

  expect(await find('TEST-412')).toBeUndefined();
});
