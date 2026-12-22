import type { Cron } from '@visor/shared/crons/crons';
import { displayTime } from '@visor/shared/time/display-time';

export const nextLabel = (cron: Cron) => {
  if (cron.nextRunAt) return `Next ${displayTime(cron.nextRunAt)}`;

  return cron.schedule.kind === 'once' && cron.runs.length ? 'Done' : 'Off';
};
