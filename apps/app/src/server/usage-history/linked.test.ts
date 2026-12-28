import { expect, it } from 'bun:test';

import type { LinkView } from '@visor/shared/link/link';

import type { ChatSpend } from './history';
import { countedOnce, linkedUsageOf, readLinkedUsage } from './linked';

const HERE = 'https://visor-m1.local';
const M3 = 'https://visor-m3.local';
const CAKE = 'https://visor-cake.local';
const SINCE = '2026-10-28';
const ASK = { range: '30d', timeZone: 'America/Chicago' } as const;

const chat = (key: string, extra: Partial<ChatSpend> = {}): ChatSpend => ({
  key,
  title: `Title of ${key}`,
  project: 'test-chambers',
  days: [
    new Map([
      [
        '2026-12-18',
        new Map([
          [
            'anthropic/claude-opus-5-6',
            { cost: 2, input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
          ],
        ]),
      ],
    ]),
  ],
  ...extra,
});

const member = (url: string, name: string) => ({ url, name, color: 'blue', icon: 'computer' });

const linkOf = (answers: Record<string, unknown>, away: string[] = []) => {
  const asked: { url: string; ask: object }[] = [];

  const view = {
    linked: true,
    self: HERE,
    master: HERE,
    members: [member(HERE, 'Mac M1'), member(M3, 'Mac M3'), member(CAKE, 'Cake')],
    sync: {},
  } as unknown as LinkView;

  return {
    asked,
    view: () => view,
    isAway: (url: string) => away.includes(url),
    askUsage: async (url: string, ask: object) => {
      asked.push({ url, ask });

      if (!(url in answers)) throw new Error('No answer.');

      return answers[url];
    },
  };
};

it('sends only the days a linked instance asked about', () => {
  const chats = [chat('TEST-1'), chat('session', { outside: true })];

  expect(linkedUsageOf(chats, '2026-12-19')).toEqual({ own: [], outside: [] });
  expect(linkedUsageOf(chats, '2026-12-18')).toMatchObject({
    own: [{ chatKey: 'TEST-1', day: '2026-12-18' }],
    outside: [{ chatKey: 'session', day: '2026-12-18' }],
  });
});

it('adds up what a linked instance kept of a ticket and what the ticket spent since', async () => {
  const link = linkOf({
    [M3]: linkedUsageOf([chat('TEST-1'), chat('TEST-1')], SINCE),
    [CAKE]: linkedUsageOf([], SINCE),
  });

  const { chats } = await readLinkedUsage(link, ASK);

  expect(chats).toHaveLength(1);
  expect(chats[0]?.days[0]?.get('2026-12-18')?.get('anthropic/claude-opus-5-6')).toEqual({
    cost: 4,
    input: 2,
    output: 4,
    cacheRead: 6,
    cacheWrite: 8,
  });
});

it("adds what linked instances spent, keeping each chat's own identity and machine", async () => {
  const link = linkOf({
    [M3]: linkedUsageOf([chat('TEST-1'), chat('session', { outside: true })], SINCE),
    [CAKE]: linkedUsageOf([], SINCE),
  });

  const { chats, note } = await readLinkedUsage(link, ASK);

  expect(chats).toEqual([
    chat(`${M3}#TEST-1`, { title: 'Title of TEST-1', instance: 'Mac M3' }),
    chat('session', { outside: true, instance: 'Mac M3' }),
  ]);
  expect(note).toBe('From Mac M1, Mac M3, and Cake.');
});

it("names the instances it couldn't count, and doesn't wait on one that's away", async () => {
  const link = linkOf({ [M3]: { something: 'else' } }, [CAKE]);
  const { chats, note } = await readLinkedUsage(link, ASK);

  expect(chats).toEqual([]);
  expect(link.asked).toEqual([{ url: M3, ask: ASK }]);
  expect(note).toBe("From Mac M1. Mac M3 and Cake couldn't be read, so their usage isn't counted.");
});

it('says nothing about instances when none are linked', async () => {
  const link = { ...linkOf({}), view: (): LinkView => ({ linked: false }) };

  expect(await readLinkedUsage(link, ASK)).toEqual({ chats: [] });
});

it('counts a session once when two instances read the same logs', () => {
  const session = chat('session', { outside: true });
  const elsewhere = chat('session', { outside: true, instance: 'Mac M3' });

  expect(countedOnce([chat('TEST-1'), session, elsewhere])).toEqual([chat('TEST-1'), session]);
});
