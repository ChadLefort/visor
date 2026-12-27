import { fromDate } from '@internationalized/date';
import {
  BEAT_MARKS,
  BOT_SLOT_MINUTES,
  cronRunMark,
  HEARTBEAT_ROW,
} from '@visor/shared/bot/overview';
import type {
  BotDay,
  BotEvent,
  BotMark,
  BotMarkState,
  BotOverview,
} from '@visor/shared/bot/overview';
import type { Ticket } from '@visor/shared/chats/ticket';
import { nextRun } from '@visor/shared/crons/cron-schedule';
import { cronRunFailed } from '@visor/shared/crons/crons';
import type { Cron } from '@visor/shared/crons/crons';
import type { HeartbeatBeat, HeartbeatSettings } from '@visor/shared/crons/heartbeat';

import { watchSaid } from '~/server/heartbeat/status';
import { nextBeat } from '~/server/heartbeat/windows';

const MINUTE = 60_000;
const SLOT = BOT_SLOT_MINUTES * MINUTE;
const SHORTEST_DAY_HOURS = 8;
const MOST_PLANNED = 300;
const MOST_DID = 8;
const MOST_NEXT = 5;

type Moment = { at: number; state: BotMarkState };

type Row = { id: string; name: string; moments: Moment[] };

type HeartbeatHistory = {
  settings: HeartbeatSettings;
  saved: boolean;
  nextAt?: number;
  beats: readonly HeartbeatBeat[];
};

type OverviewSources = {
  heartbeat: HeartbeatHistory;
  crons: readonly Cron[];
  chats: readonly Ticket[];
};

const WORST_FIRST: readonly BotMarkState[] = [
  'failed',
  'missed',
  'held',
  'done',
  'quiet',
  'planned',
];

const planned = (
  first: number | undefined,
  next: (at: number) => number | undefined,
  end: number,
): Moment[] => {
  const moments: Moment[] = [];

  for (
    let at = first;
    at !== undefined && at < end && moments.length < MOST_PLANNED;
    at = next(at)
  ) {
    moments.push({ at, state: 'planned' });
  }

  return moments;
};

const nextCheck = ({ settings, nextAt }: HeartbeatHistory, now: number) => {
  if (!settings.enabled || !nextAt) return undefined;

  return nextAt > now ? nextAt : nextBeat(now, settings);
};

const nextCronRun = ({ enabled, nextRunAt, schedule, timeZone }: Cron, now: number) => {
  if (!enabled || !nextRunAt) return undefined;

  const at = Date.parse(nextRunAt);

  return at > now ? at : nextRun(schedule, timeZone, new Date(now))?.getTime();
};

const heartbeatRow = (heartbeat: HeartbeatHistory, now: number, end: number): Row => ({
  id: HEARTBEAT_ROW,
  name: 'Heartbeat',
  moments: [
    ...heartbeat.beats.map(({ at, outcome }) => ({
      at: Date.parse(at),
      state: BEAT_MARKS[outcome],
    })),
    ...planned(nextCheck(heartbeat, now), (at) => nextBeat(at, heartbeat.settings), end),
  ],
});

const cronRow = (cron: Cron, now: number, end: number): Row => ({
  id: cron.id,
  name: cron.name,
  moments: [
    ...cron.runs.map((run) => ({ at: Date.parse(run.at), state: cronRunMark(run) })),
    ...planned(
      nextCronRun(cron, now),
      (at) => nextRun(cron.schedule, cron.timeZone, new Date(at))?.getTime(),
      end,
    ),
  ],
});

const marksOf = (moments: readonly Moment[], start: number): BotMark[] => {
  const slots = new Map<number, Moment[]>();

  for (const moment of moments) {
    const slot = Math.floor((moment.at - start) / SLOT);

    slots.set(slot, [...(slots.get(slot) ?? []), moment]);
  }

  return [...slots]
    .sort(([a], [b]) => a - b)
    .map(([slot, within]) => ({
      at: new Date(start + slot * SLOT).toISOString(),
      state: WORST_FIRST.find((state) => within.some((each) => each.state === state)) ?? 'planned',
      count: within.length,
    }));
};

const dayOf = (sources: OverviewSources, now: number): BotDay => {
  const zoned = fromDate(new Date(now), sources.heartbeat.settings.timeZone);
  const midnight = zoned.set({ hour: 0, minute: 0, second: 0, millisecond: 0 });
  const today = midnight.toDate().getTime();
  const tomorrow = midnight.add({ days: 1 }).toDate().getTime();

  const rows = [
    heartbeatRow(sources.heartbeat, now, tomorrow),
    ...sources.crons.map((cron) => cronRow(cron, now, tomorrow)),
  ]
    .map((row) => ({
      ...row,
      moments: row.moments.filter(({ at }) => at >= today && at < tomorrow),
    }))
    .filter(({ moments }) => moments.length);

  const times = [now, ...rows.flatMap(({ moments }) => moments.map(({ at }) => at))];
  const hour = 60 * MINUTE;
  const first = Math.floor((Math.min(...times) - today) / hour);
  const last = Math.ceil((Math.max(...times) + SLOT - today) / hour);
  const hours = Math.round((tomorrow - today) / hour);
  const until = Math.min(hours, Math.max(last, first + SHORTEST_DAY_HOURS));
  const from = Math.max(0, Math.min(first, until - SHORTEST_DAY_HOURS));
  const start = today + from * hour;

  return {
    start: new Date(start).toISOString(),
    end: new Date(today + until * hour).toISOString(),
    rows: rows.map(({ id, name, moments }) => ({ id, name, marks: marksOf(moments, start) })),
  };
};

const beatEvents = (beats: readonly HeartbeatBeat[]) =>
  beats.flatMap(({ at, outcome, noticed, chat, error }): BotEvent[] => {
    if (outcome === 'quiet' || outcome === 'nothing') return [];

    const detail = error ?? noticed?.join(' · ');

    return [
      {
        id: `heartbeat:${at}`,
        kind: 'heartbeat',
        title: {
          sent: 'Heartbeat messaged you',
          held: 'Heartbeat is holding something for later',
          failed: 'Heartbeat check failed',
          skipped: 'Heartbeat check skipped',
        }[outcome],
        at,
        failed: outcome === 'failed' || outcome === 'skipped',
        ...(detail ? { detail } : {}),
        ...(chat ? { chat } : {}),
      },
    ];
  });

const RUN_TITLES = { started: '', skipped: ' skipped', missed: ' missed a run', failed: ' failed' };

const cronEvents = (crons: readonly Cron[], chats: ReadonlyMap<string, Ticket>) =>
  crons.flatMap((cron) =>
    cron.runs
      .filter((run) => run.status === 'started' || cronRunFailed(run))
      .map((run): BotEvent => {
        const chat = run.chat ? chats.get(run.chat) : undefined;
        const detail = run.error ?? chat?.question ?? chat?.failure?.message;

        return {
          id: `${cron.id}:${run.at}`,
          kind: 'cron',
          title: `${cron.name}${RUN_TITLES[run.status]}`,
          at: run.at,
          failed: cronRunFailed(run),
          ...(detail ? { detail } : {}),
          ...(run.chat ? { chat: run.chat } : {}),
        };
      }),
  );

const askedEvents = (chats: readonly Ticket[]) =>
  chats.flatMap(({ key, origin, summary, updatedAt }): BotEvent[] =>
    origin === 'discord' || origin === 'voice'
      ? [
          {
            id: key,
            kind: origin,
            title: origin === 'discord' ? 'You asked on Discord' : 'You asked out loud',
            detail: summary,
            at: updatedAt,
            failed: false,
            chat: key,
          },
        ]
      : [],
  );

const upNext = ({ heartbeat, crons }: OverviewSources, now: number): BotOverview['next'] =>
  [
    {
      id: HEARTBEAT_ROW,
      kind: 'heartbeat' as const,
      title: 'Heartbeat check',
      at: nextCheck(heartbeat, now),
    },
    ...crons.map((cron) => ({
      id: cron.id,
      kind: 'cron' as const,
      title: cron.name,
      at: nextCronRun(cron, now),
    })),
  ].flatMap(({ at, ...next }) =>
    at === undefined ? [] : [{ ...next, at: new Date(at).toISOString() }],
  );

export const botOverview = (sources: OverviewSources, now: number): BotOverview => {
  const { heartbeat, crons, chats } = sources;

  return {
    watch: watchSaid(heartbeat.settings, now),
    canCheck: heartbeat.saved,
    day: dayOf(sources, now),
    did: [
      ...beatEvents(heartbeat.beats),
      ...cronEvents(crons, new Map(chats.map((chat) => [chat.key, chat]))),
      ...askedEvents(chats),
    ]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, MOST_DID),
    next: upNext(sources, now)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .slice(0, MOST_NEXT),
  };
};
