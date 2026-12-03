import type { Cron } from '@visor/shared/crons/crons';
import { displayTime } from '@visor/ui/display-time';

export const nextLabel = (cron: Cron) => {
  if (cron.nextRunAt) return `Next ${displayTime(cron.nextRunAt)}`;

  return cron.schedule.kind === 'once' && cron.runs.length ? 'Done' : 'Off';
};
