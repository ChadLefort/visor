import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import type { Cron } from '@visor/shared/crons/crons';
import { localTimeZone } from '@visor/shared/time/time-zone';

export const whenWords = ({ schedule, timeZone }: Pick<Cron, 'schedule' | 'timeZone'>) => {
  const words = describeSchedule(schedule);

  return timeZone === localTimeZone() ? words : `${words} (${timeZone.replaceAll('_', ' ')})`;
};

export const discordWords = ({ discordDm }: Pick<Cron, 'discordDm'>) =>
  discordDm ? 'DMs you on Discord' : 'Posts to Discord';
