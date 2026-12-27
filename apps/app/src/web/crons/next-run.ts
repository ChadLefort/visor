import type { Cron } from '@visor/shared/crons/crons';
import { displayClock, displayTime } from '@visor/shared/time/display-time';

export const nextLabel = (cron: Cron) => {
  if (cron.nextRunAt) return `Next ${displayTime(cron.nextRunAt)}`;

  return cron.schedule.kind === 'once' && cron.runs.length ? 'Done' : 'Off';
};

const DAY = 86_400_000;

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);

export const runTime = (value: string, now: number) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return 'Unknown time';

  const days = Math.round((midnight(date.getTime()) - midnight(now)) / DAY);
  const day = days === 0 ? 'Today' : (Math.abs(days) < 7 ? weekday : shortDate).format(date);

  return `${day}, ${displayClock(value)}`;
};
