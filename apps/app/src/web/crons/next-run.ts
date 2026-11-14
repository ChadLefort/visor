import type { Cron } from '@visor/shared/crons';
import { displayTime } from '@visor/ui/display-time';

/** When a cron runs next, or why it won't. */
export const nextLabel = (cron: Cron) => {
  if (cron.nextRunAt) return `Next ${displayTime(cron.nextRunAt)}`;

  return cron.schedule.kind === 'once' && cron.runs.length ? 'Done' : 'Off';
};
