import { expect, it } from 'bun:test';

import { HEARTBEAT_ROW } from '@visor/shared/bot/overview';
import type { Cron } from '@visor/shared/crons/crons';
import { defaultHeartbeat } from '@visor/shared/crons/heartbeat';
import type { HeartbeatBeat } from '@visor/shared/crons/heartbeat';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { botOverview } from './overview';

const ZONE = 'America/New_York';

const at = (time: string, day = 16) =>
  new Date(`2026-11-${String(day).padStart(2, '0')}T${time}:00-05:00`).toISOString();

const NOW = Date.parse(at('13:40'));

const cron = (fields: Partial<Cron>): Cron => ({
  id: 'cron-triage',
  name: 'Triage new error reports',
  prompt: 'Group the new error reports.',
  schedule: { kind: 'interval', every: 1, unit: 'hours' },
  timeZone: ZONE,
  enabled: true,
  revision: 1,
  createdAt: at('06:00'),
  updatedAt: at('06:00'),
  summary: 'Every hour',
  runs: [],
  ...fields,
});

const beats: HeartbeatBeat[] = [
  { at: at('13:30'), outcome: 'nothing' },
  { at: at('13:00'), outcome: 'sent', noticed: ['TEST-431 is waiting'], chat: 'chat-beat' },
  { at: at('20:30', 15), outcome: 'sent' },
];

const heartbeat = {
  settings: { ...defaultHeartbeat(ZONE), enabled: true },
  saved: true,
  nextAt: Date.parse(at('14:00')),
  beats,
};

const base = dashboard.chats?.[0] ?? dashboard.tickets[0];

const read = (fields: Partial<Parameters<typeof botOverview>[0]> = {}) =>
  botOverview({ heartbeat, crons: [], chats: [], ...fields }, NOW);

const row = (overview: ReturnType<typeof read>, id: string) =>
  overview.day.rows.find((each) => each.id === id)?.marks ?? [];

it("plans the heartbeat's checks to the end of its hours, and leaves other days out", () => {
  const marks = row(read(), HEARTBEAT_ROW);

  expect(marks.slice(0, 3)).toEqual([
    { at: at('13:00'), state: 'done', count: 1 },
    { at: at('13:30'), state: 'quiet', count: 1 },
    { at: at('14:00'), state: 'planned', count: 1 },
  ]);
  expect(marks.at(-1)).toEqual({ at: at('20:30'), state: 'planned', count: 1 });
});

it('a half hour with several runs shows the worst of them', () => {
  const overview = read({
    crons: [
      cron({
        enabled: false,
        runs: [
          { at: at('11:20'), status: 'started' },
          { at: at('11:10'), status: 'failed', error: "The model didn't answer in time." },
          { at: at('11:00'), status: 'started' },
        ],
      }),
    ],
  });

  expect(row(overview, 'cron-triage')).toEqual([{ at: at('11:00'), state: 'failed', count: 3 }]);
});

it('a cron switched off plans nothing, and one with nothing today has no row', () => {
  const overview = read({
    crons: [cron({ enabled: false, nextRunAt: at('14:00') })],
    heartbeat: { ...heartbeat, settings: { ...heartbeat.settings, enabled: false }, beats: [] },
  });

  expect(overview.day.rows).toEqual([]);
  expect(overview.next).toEqual([]);
});

it('tells what it did newest first, with what went wrong and where to read it', () => {
  const overview = read({
    crons: [
      cron({
        runs: [
          { at: at('11:00'), status: 'failed', error: "The model didn't answer in time." },
          { at: at('10:00'), status: 'started', chat: 'chat-cron' },
          { at: at('09:00'), status: 'skipped' },
        ],
      }),
    ],
    chats: [
      {
        ...base,
        key: 'chat-asked',
        origin: 'discord',
        summary: 'Is chamber 09 ready?',
        createdAt: at('06:10'),
        updatedAt: at('10:24'),
      },
    ],
  });

  expect(overview.did.slice(0, 4)).toEqual([
    {
      id: `heartbeat:${at('13:00')}`,
      kind: 'heartbeat',
      title: 'Heartbeat messaged you',
      detail: 'TEST-431 is waiting',
      at: at('13:00'),
      failed: false,
      chat: 'chat-beat',
    },
    {
      id: `cron-triage:${at('11:00')}`,
      kind: 'cron',
      title: 'Triage new error reports failed',
      detail: "The model didn't answer in time.",
      at: at('11:00'),
      failed: true,
    },
    {
      id: 'chat-asked',
      kind: 'discord',
      title: 'You asked on Discord',
      detail: 'Is chamber 09 ready?',
      at: at('10:24'),
      failed: false,
      chat: 'chat-asked',
    },
    {
      id: `cron-triage:${at('10:00')}`,
      kind: 'cron',
      title: 'Triage new error reports',
      at: at('10:00'),
      failed: false,
      chat: 'chat-cron',
    },
  ]);
});

it('lists what runs next, soonest first', () => {
  const overview = read({
    crons: [
      cron({ id: 'cron-cake', name: 'Cake delivery check', nextRunAt: at('15:00') }),
      cron({ nextRunAt: at('13:50') }),
    ],
  });

  expect(overview.next.map(({ title }) => title)).toEqual([
    'Triage new error reports',
    'Heartbeat check',
    'Cake delivery check',
  ]);
});

it('a check or run under way shows the one after it as next', () => {
  const overview = read({
    heartbeat: { ...heartbeat, nextAt: Date.parse(at('13:30')) },
    crons: [
      cron({
        schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['13:00', '17:00'] },
        nextRunAt: at('13:00'),
      }),
    ],
  });

  expect(overview.next.map(({ id, at: time }) => [id, time])).toEqual([
    [HEARTBEAT_ROW, at('14:10')],
    ['cron-triage', at('17:00')],
  ]);
  expect(row(overview, 'cron-triage')).toEqual([{ at: at('17:00'), state: 'planned', count: 1 }]);
});

it('a skipped heartbeat check says why', () => {
  const overview = read({
    heartbeat: {
      ...heartbeat,
      beats: [{ at: at('13:00'), outcome: 'skipped', error: 'Automatic runs are paused.' }],
    },
  });

  expect(overview.did).toMatchObject([
    { title: 'Heartbeat check skipped', detail: 'Automatic runs are paused.', failed: true },
  ]);
});
