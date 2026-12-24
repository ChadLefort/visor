import { expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { GithubPull } from '@visor/shared/github/github';
import { withStanding } from '@visor/shared/github/github-stage';

import { createCollector } from './collect';
import { decide, isQuiet } from './decide';
import { calendarSignals, pullSignals, ticketSignals } from './signals';
import { currentWindow, nextBeat, nextWindowStart } from './windows';

const MINUTE = 60_000;

const hours = {
  windows: [
    { start: '09:00', end: '11:00' },
    { start: '13:00', end: '21:00' },
  ],
  timeZone: 'America/Chicago',
  everyMinutes: 30 as const,
};

// Wall-clock times in Chicago on a day without a DST change.
const chicago = (time: string) => new Date(`2026-10-20T${time}:00-05:00`).getTime();

test('it may message inside the windows and waits out the gaps', () => {
  expect(currentWindow(chicago('09:30'), hours)?.start).toBe('09:00');
  expect(currentWindow(chicago('12:00'), hours)).toBeUndefined();
  expect(currentWindow(chicago('21:00'), hours)).toBeUndefined();
  expect(nextWindowStart(chicago('11:30'), hours)).toBe(chicago('13:00'));
  expect(nextWindowStart(chicago('22:00'), hours)).toBe(
    new Date('2026-10-21T09:00:00-05:00').getTime(),
  );
});

test('chosen days skip the rest, and no hours or no days means it never checks', () => {
  const weekdays = { ...hours, days: [1, 2, 3, 4, 5] };
  const friday = new Date('2026-10-23T22:00:00-05:00').getTime();

  expect(currentWindow(chicago('09:30'), { ...hours, days: [1] })).toBeUndefined();
  expect(nextWindowStart(friday, weekdays)).toBe(new Date('2026-10-26T09:00:00-05:00').getTime());
  expect(nextBeat(chicago('09:00'), { ...hours, windows: [] })).toBeUndefined();
  expect(nextBeat(chicago('09:00'), { ...hours, days: [] })).toBeUndefined();
});

test('a window start skipped by the clocks springing forward still opens in order', () => {
  const windows = [
    { start: '02:30', end: '02:45' },
    { start: '03:15', end: '05:00' },
  ];

  expect(
    nextWindowStart(new Date('2027-03-14T01:00:00-06:00').getTime(), { ...hours, windows }),
  ).toBe(new Date('2027-03-14T03:15:00-05:00').getTime());
});

test('the next check is a beat later, or when the next window opens', () => {
  expect(nextBeat(chicago('09:00'), hours)).toBe(chicago('09:30'));
  expect(nextBeat(chicago('10:40'), hours)).toBe(chicago('13:00'));
  expect(nextBeat(chicago('06:00'), hours)).toBe(chicago('09:00'));
});

const meeting = { id: 'calendar:standup', text: 'Standup soon', urgent: true };
const failing = { id: 'pull:a#1:checks:failed', text: 'Checks failed' };
const now = chicago('14:00');
const check = { now, quietMinutes: 120, unread: [] };

test('only news counts, and news is held through the quiet stretch', () => {
  expect(decide([failing], { seen: [failing.id], held: [] }, check).action).toBe('nothing');

  const held = decide([failing], { seen: [], held: [], lastSentAt: now - 30 * MINUTE }, check);

  expect(held).toMatchObject({ action: 'hold', held: [failing], seen: [failing.id] });

  const later = decide(
    [failing, meeting],
    { seen: held.seen, held: held.held, lastSentAt: now - 30 * MINUTE },
    { ...check, now: now + 2 * 60 * MINUTE },
  );

  expect(later).toMatchObject({ action: 'ask', news: [failing, meeting] });
});

test('a meeting can’t wait, held news that stopped being true is dropped', () => {
  const memory = { seen: [], held: [failing], lastSentAt: now - 10 * MINUTE };

  expect(decide([meeting], memory, check)).toMatchObject({ action: 'ask', news: [meeting] });
});

test('a source that failed keeps its news, so it isn’t new again next time', () => {
  const decision = decide([], { seen: [failing.id], held: [] }, { ...check, unread: ['pull:'] });

  expect(decision).toMatchObject({ action: 'nothing', seen: [failing.id] });
});

test('the model says quiet in so many words', () => {
  expect(isQuiet('QUIET')).toBe(true);
  expect(isQuiet(' quiet. ')).toBe(true);
  expect(isQuiet('Quiet day, but your standup is soon.')).toBe(false);
});

const pull = (overrides: Partial<GithubPull>): GithubPull =>
  withStanding({
    repository: 'acme/site',
    number: 7,
    title: 'Fix login',
    url: 'https://github.com/acme/site/pull/7',
    author: 'chell',
    draft: false,
    state: 'open',
    branch: 'fix-login',
    base: 'main',
    additions: 1,
    deletions: 1,
    review: 'required',
    mergeable: 'mergeable',
    checks: 'passed',
    labels: [],
    updatedAt: '2026-10-20T12:00:00Z',
    stage: 'review',
    statusLabel: 'Review required',
    ...overrides,
  });

test('pull requests name their state, and drafts and closed ones are left out', () => {
  const signals = pullSignals({
    login: 'chell',
    authored: [
      pull({ checks: 'failed', review: 'changes' }),
      pull({ number: 8, draft: true, checks: 'failed' }),
    ],
    reviewing: [pull({ number: 9, author: 'sam' }), pull({ number: 10, state: 'merged' })],
  });

  expect(signals.map((signal) => signal.id)).toEqual([
    'pull:acme/site#7:checks:failed',
    'pull:acme/site#7:review:changes',
    'review:acme/site#9',
  ]);
});

test('only timed meetings starting soon are news', () => {
  const now = chicago('09:00');
  const at = (minutes: number) => new Date(now + minutes * MINUTE).toISOString();

  const signals = calendarSignals(
    [
      { calendar: 'work', summary: 'Standup', start: { dateTime: at(10) } },
      { calendar: 'work', summary: 'Planning', start: { dateTime: at(90) } },
      { calendar: 'work', summary: 'Holiday', start: { date: '2026-10-20' } },
    ],
    now,
    35 * MINUTE,
  );

  expect(signals).toEqual([
    { id: `calendar:work:${at(10)}:Standup`, text: '"Standup" starts in 10 min', urgent: true },
  ]);

  const started = calendarSignals(
    [
      { calendar: 'work', summary: 'Standup', start: { dateTime: at(-2) } },
      { calendar: 'work', summary: 'Offsite', start: { dateTime: at(-30) } },
    ],
    now,
    35 * MINUTE,
  );

  expect(started.map((signal) => signal.text)).toEqual(['"Standup" is starting now']);
});

test('a source that fails, or isn’t watched, keeps its news as it was', async () => {
  const collect = createCollector({
    pulls: async () => {
      throw new Error('gh is signed out');
    },
    calendar: async () => [],
    items: async () => [],
    pull: async () => {
      throw new Error('Not read.');
    },
  });

  expect(
    await collect({ ...hours, sources: ['tickets', 'pulls'] } as never, chicago('09:00')),
  ).toEqual({ signals: [], unread: ['pull:', 'review:', 'fix:', 'calendar:'] });
});

test('reads the board once however many sources need it', async () => {
  let reads = 0;

  const collect = createCollector({
    items: async () => {
      reads += 1;

      return [];
    },
    pulls: async () => ({ login: 'owner', authored: [], reviewing: [] }),
    calendar: async () => [],
    pull: async () => {
      throw new Error('Not read.');
    },
  });

  const { unread } = await collect(
    { ...hours, sources: ['tickets', 'feedback'] } as never,
    chicago('09:00'),
  );

  expect(unread).toEqual(['pull:', 'review:', 'calendar:']);
  expect(reads).toBe(1);
});

test('a ticket finished more than a day ago is old news', () => {
  const now = chicago('09:00');

  const ticket = (key: string, hoursAgo: number) =>
    ({
      key,
      summary: key,
      status: 'completed',
      stage: 'babysit',
      stages: [],
      results: [],
      updatedAt: new Date(now - hoursAgo * 60 * MINUTE).toISOString(),
    }) as unknown as Ticket;

  expect(
    ticketSignals([ticket('PROJ-1', 2), ticket('PROJ-2', 30)], now).map((signal) => signal.text),
  ).toEqual(['PROJ-1 · Completed: PROJ-1']);
});
