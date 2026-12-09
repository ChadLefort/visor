import { cronRunFailed } from '@visor/shared/crons/crons';
import type { Cron } from '@visor/shared/crons/crons';
import { DiscordIcon } from '@visor/ui/marks/BrandIcons';

import type { FilterDef } from '~/web/shared/filters/filters';

const failedLast = ({ runs: [run] }: Cron) => run !== undefined && cronRunFailed(run);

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
