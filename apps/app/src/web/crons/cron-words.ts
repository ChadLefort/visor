import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import type { Cron } from '@visor/shared/crons/crons';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { DiscordIcon } from '@visor/ui/marks/BrandIcons';
import { FileCode, FolderGit2, Shield } from 'lucide-react';

export const whenWords = ({ schedule, timeZone }: Pick<Cron, 'schedule' | 'timeZone'>) => {
  const words = describeSchedule(schedule);

  return timeZone === localTimeZone() ? words : `${words} (${timeZone.replaceAll('_', ' ')})`;
};

const discordWords = ({ discordDm }: Pick<Cron, 'discordDm'>) =>
  discordDm ? 'DMs you on Discord' : 'Posts to Discord';

export const cronMarks = (cron: Cron) => [
  ...(cron.project ? [{ Icon: FolderGit2, text: `In ${repositoryName(cron.project)}` }] : []),
  ...(cron.script ? [{ Icon: FileCode, text: `Runs ${cron.script}` }] : []),
  ...(cron.discord ? [{ Icon: DiscordIcon, text: discordWords(cron) }] : []),
  ...(cron.inVm ? [{ Icon: Shield, text: VM_WORDS.cron.note }] : []),
];
