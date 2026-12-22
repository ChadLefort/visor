import { basename } from 'node:path';

import { useQuery } from '@tanstack/react-query';
import { useOpenView } from '@visor/cli-shared/chat/backend/useOpenLink';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import { RowName } from '@visor/cli-shared/page/RowName';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { ServicesUp } from '../worktrees/WorktreeLines';

type Read = { data?: readonly unknown[]; error: Error | null };

const saying = ({ data, error }: Read) => {
  if (error) return { text: error.message, failed: true };

  if (!data) return { text: 'Checking worktrees...' };

  return data.length ? undefined : { text: 'No managed worktrees running.' };
};

export const useRunningGroup = (): RowGroup => {
  const hex = useHex();
  const openView = useOpenView();
  const running = useQuery(useWorktreeQueries().running());

  return {
    id: 'worktrees',
    label: 'Worktrees',
    note: running.data?.length ? String(running.data.length) : undefined,
    says: saying(running),
    rows: (running.data ?? []).map(({ workspace, container, services, phone = [] }) => {
      const served = [...services, ...phone];

      return {
        id: workspace,
        start: (
          <RowName
            icon={container ? icons.docker : icons.worktree}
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
