import { basename } from 'node:path';

import { useQuery } from '@tanstack/react-query';
import { headingOf, sharedSections } from '@visor/cli-shared/app/sections';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import { RowName } from '@visor/cli-shared/page/RowName';
import { saysOf } from '@visor/cli-shared/page/says-of';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { ServicesUp } from '../worktrees/WorktreeLines';

export const useRunningGroup = (): RowGroup => {
  const hex = useHex();
  const openView = useOpenView();
  const running = useQuery(useWorktreeQueries().running());

  return {
    ...headingOf(sharedSections.worktrees),
    id: 'worktrees',
    note: running.data?.length ? String(running.data.length) : undefined,
    says: saysOf(running, {
      reading: 'Checking worktrees...',
      none: 'No managed worktrees running.',
    }),
    rows: (running.data ?? []).map(({ workspace, services, phone = [] }) => {
      const served = [...services, ...phone];

      return {
        id: workspace,
        start: (
          <RowName
            icon={icons.worktree}
            color={hex.success}
            label={basename(workspace)}
            rest={served.map(({ service, port }) => `${service} :${port}`).join('  ')}
          />
        ),
        end: <ServicesUp count={served.length} />,
        run: () => openView({ name: 'worktrees', at: workspace }),
      };
    }),
  };
};
