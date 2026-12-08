import type { MemoryReviewSettings } from '@visor/shared/agents/memory';
import { nextRun } from '@visor/shared/crons/cron-schedule';
import { EVERY_DAY } from '@visor/shared/crons/crons';

type When = Pick<MemoryReviewSettings, 'time' | 'days' | 'timeZone'>;

export const nextReview = (now: number, { time, days = EVERY_DAY, timeZone }: When) =>
  nextRun({ kind: 'weekly', days, times: [time] }, timeZone, new Date(now))?.getTime();
