import {
  CalendarDateTime,
  now,
  parseDateTime,
  parseTime,
  Time,
  toCalendarDateTime,
} from '@internationalized/date';
import type { CronSchedule } from '@visor/shared/crons';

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

// Tomorrow at 9:00, the start a new one-off most likely wants.
const tomorrowMorning = (timeZone: string) => {
  const today = toCalendarDateTime(now(timeZone));

  return new CalendarDateTime(today.year, today.month, today.day, 9).add({ days: 1 });
};

export const draftFromSchedule = (
  schedule: CronSchedule | undefined,
  timeZone: string,
): ScheduleDraft => {
  const draft: ScheduleDraft = {
    kind: schedule?.kind ?? 'weekly',
    at: tomorrowMorning(timeZone),
    days: [1, 2, 3, 4, 5],
    times: [timeRow(new Time(9))],
    day: 1,
    every: 30,
    unit: 'minutes',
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

/** The schedule the draft describes, or nothing while a field is incomplete. */
export const scheduleFromDraft = (draft: ScheduleDraft): CronSchedule | undefined => {
  switch (draft.kind) {
    case 'once':
      return draft.at ? { kind: 'once', at: draft.at.toString().slice(0, 16) } : undefined;
    case 'weekly': {
      const clocks = times(draft);

      return clocks && draft.days.length
        ? { kind: 'weekly', days: draft.days.toSorted(), times: clocks }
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
