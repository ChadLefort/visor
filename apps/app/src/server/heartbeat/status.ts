import { fromDate, toCalendarDate } from '@internationalized/date';
import { HEARTBEAT_OUTCOME_LABELS, heartbeatNever } from '@visor/shared/crons/heartbeat';
import type {
  HeartbeatBeat,
  HeartbeatSettings,
  HeartbeatView,
} from '@visor/shared/crons/heartbeat';

import { localDay } from '~/server/time/local-day';
import { whenSaid } from '~/server/time/when-said';

import { currentWindow, nextWindowStart, windowEnd } from './windows';

type StatusOf = Pick<HeartbeatView, 'settings' | 'nextAt'> & { beats: HeartbeatBeat[] };

export const heartbeatStatus = ({ settings, nextAt, beats }: StatusOf, now: Date) => {
  const last = beats[0];

  const lastCheck =
    last &&
    `Last check ${whenSaid(last.at, now, settings.timeZone)}: ${HEARTBEAT_OUTCOME_LABELS[last.outcome].toLowerCase()}`;

  if (!settings.enabled) return lastCheck ?? 'Off';

  if (heartbeatNever(settings)) return 'On, but it never checks without hours or days';

  return (
    [nextAt && `Next check ${whenSaid(nextAt, now, settings.timeZone)}`, lastCheck]
      .filter(Boolean)
      .join(' · ') || 'On'
  );
};

const clock = (at: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })
    .format(at)
    .replace(':00', '');

const dayBefore = (at: number, now: number, timeZone: string) => {
  const day = localDay(at, timeZone);

  if (day === localDay(now, timeZone)) return '';

  if (
    day ===
    toCalendarDate(fromDate(new Date(now), timeZone))
      .add({ days: 1 })
      .toString()
  ) {
    return ' tomorrow';
  }

  return ` ${new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(at)}`;
};

export const watchSaid = (settings: HeartbeatSettings, now: number) => {
  const { timeZone } = settings;

  if (!settings.enabled) return 'Not on watch.';

  const window = currentWindow(now, settings);

  if (window) return `On watch until ${clock(windowEnd(now, window, timeZone), timeZone)}.`;

  const next = heartbeatNever(settings) ? undefined : nextWindowStart(now, settings);

  if (!next) return 'On watch once you pick hours.';

  return `Back on watch${dayBefore(next, now, timeZone)} at ${clock(next, timeZone)}.`;
};

export const beatsSaid = (beats: HeartbeatBeat[], now: Date, timeZone: string) =>
  beats.map((beat) => {
    const when = whenSaid(beat.at, now, timeZone);

    return { ...beat, when: when.charAt(0).toUpperCase() + when.slice(1) };
  });
