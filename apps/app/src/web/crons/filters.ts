import type { Cron } from '@visor/shared/crons';
import { DiscordIcon } from '@visor/ui/BrandIcons';

import type { FilterDef } from '@/web/shared/filters/filters';

// A cron switched off has had its failure dealt with. A skip with a reason lost its linked
// to-do or event; one without just had a script with nothing to say.
const failedLast = ({ runs: [run] }: Cron) =>
  run?.status === 'failed' ||
  run?.status === 'missed' ||
  (run?.status === 'skipped' && Boolean(run.error));

// Whether a cron runs, then what it is, so On and Scripts shows the scripts that run.
export const CRON_FILTERS: FilterDef<Cron>[] = [
  { id: 'attention', label: 'Needs attention', test: (cron) => cron.enabled && failedLast(cron) },
  { id: 'on', label: 'On', test: (cron) => cron.enabled },
  { id: 'off', label: 'Off', test: (cron) => !cron.enabled },
  {
    id: 'discord',
    label: 'Discord',
    icon: DiscordIcon,
    group: 'Kind',
    test: (cron) => Boolean(cron.discord),
  },
  { id: 'script', label: 'Scripts', group: 'Kind', test: (cron) => Boolean(cron.script) },
  { id: 'project', label: 'In a project', group: 'Kind', test: (cron) => Boolean(cron.project) },
];
