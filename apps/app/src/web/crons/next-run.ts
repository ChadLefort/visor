import type { Cron } from '@visor/shared/crons/crons';
import { displayClock, displayTime } from '@visor/shared/time/display-time';

const restingLabel = ({ schedule, runs }: Cron) =>
  schedule.kind === 'once' && runs.length ? 'Done' : 'Off';

export const nextLabel = (cron: Cron) =>
  cron.nextRunAt ? `Next ${displayTime(cron.nextRunAt)}` : restingLabel(cron);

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

export const nextTime = (cron: Cron, now: number) =>
  cron.nextRunAt ? runTime(cron.nextRunAt, now) : restingLabel(cron);
