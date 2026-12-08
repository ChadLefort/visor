import { now, parseDateTime, parseTime, toCalendarDateTime } from '@internationalized/date';
import type { CalendarDateTime, Time } from '@internationalized/date';
import { CRON_DRAFT_DEFAULTS } from '@visor/shared/crons/crons';
import type { CronSchedule } from '@visor/shared/crons/crons';

export type ScheduleKind = CronSchedule['kind'];

type TimeRow = { key: string; time: Time | null };

export const timeRow = (time: Time | null = null): TimeRow => ({ key: crypto.randomUUID(), time });

/** Every kind's values, so switching between kinds keeps what was entered. */
export type ScheduleDraft = {
  kind: ScheduleKind;
  at: CalendarDateTime | null;
  days: number[];
  /** Keyed so a half-typed time stays in its row when another row is removed. */
  times: TimeRow[];
  day: number;
  every: number;
  unit: 'minutes' | 'hours';
};

const pad = (value: number) => String(value).padStart(2, '0');

const clock = (time: Time) => `${pad(time.hour)}:${pad(time.minute)}`;

const DEFAULT_TIME = parseTime(CRON_DRAFT_DEFAULTS.time);

const tomorrowAtDefault = (timeZone: string) =>
  toCalendarDateTime(now(timeZone), DEFAULT_TIME).add({ days: 1 });

export const draftFromSchedule = (
  schedule: CronSchedule | undefined,
  timeZone: string,
): ScheduleDraft => {
  const draft: ScheduleDraft = {
    kind: schedule?.kind ?? CRON_DRAFT_DEFAULTS.kind,
    at: tomorrowAtDefault(timeZone),
    days: [...CRON_DRAFT_DEFAULTS.days],
    times: [timeRow(DEFAULT_TIME)],
    day: CRON_DRAFT_DEFAULTS.day,
    every: CRON_DRAFT_DEFAULTS.every,
    unit: CRON_DRAFT_DEFAULTS.unit,
  };

  switch (schedule?.kind) {
    case 'once':
      return { ...draft, at: parseDateTime(schedule.at) };
    case 'weekly':
      return {
        ...draft,
        days: schedule.days,
        times: schedule.times.map((time) => timeRow(parseTime(time))),
      };
    case 'monthly':
      return {
        ...draft,
        day: schedule.day,
        times: schedule.times.map((time) => timeRow(parseTime(time))),
      };
    case 'interval':
      return { ...draft, every: schedule.every, unit: schedule.unit };
    default:
      return draft;
  }
};

const times = (draft: ScheduleDraft) => {
  const values = draft.times.flatMap(({ time }) => (time ? [clock(time)] : []));

  return values.length && values.length === draft.times.length
    ? [...new Set(values)].toSorted()
    : undefined;
};

export const scheduleFromDraft = (draft: ScheduleDraft): CronSchedule | undefined => {
  switch (draft.kind) {
    case 'once':
      return draft.at ? { kind: 'once', at: draft.at.toString().slice(0, 16) } : undefined;
    case 'weekly': {
      const clocks = times(draft);

      return clocks && draft.days.length
        ? { kind: 'weekly', days: draft.days.toSorted((a, b) => a - b), times: clocks }
        : undefined;
    }
    case 'monthly': {
      const clocks = times(draft);

      return clocks && Number.isInteger(draft.day)
        ? { kind: 'monthly', day: draft.day, times: clocks }
        : undefined;
    }
    case 'interval':
      return Number.isInteger(draft.every)
        ? { kind: 'interval', every: draft.every, unit: draft.unit }
        : undefined;
  }
};
