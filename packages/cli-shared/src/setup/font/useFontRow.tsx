import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useState } from 'react';

import { TERMINAL_FONT_KEY } from '../client/query-keys';

export const FONT_ROW_LINES = 4;

export const useFontRow = (): PageRow[] => {
  const hex = useHex();
  const { font } = useApp().setup;
  const queryClient = useQueryClient();
  const run = useRun();
  const [changing, setChanging] = useState(false);

  const { data: lacksIcons } = useQuery({
    queryKey: TERMINAL_FONT_KEY,
    queryFn: async () => (await font?.lacksIcons()) ?? false,
    staleTime: Infinity,
  });

  if (!font || !lacksIcons) return [];

  const change = async () => {
    await font.useNerdFont();
    queryClient.setQueryData(TERMINAL_FONT_KEY, false);
  };

  // oxlint-disable-next-line visor/comments -- Menlo and SF Mono have the arrow, and none of the Nerd Font icons
  // Its icon has to show in the font that lacks the others.
  return [
    {
      id: 'font',
      does: 'Use it',
      start: (
        <box flexDirection="column" flexShrink={1}>
          <RowName
            icon={icons.arrow}
            color={hex.warn}
            label={changing ? 'Changing the font...' : 'Use JetBrains Mono'}
          />
          <text fg={hex.muted} wrapMode="word" paddingLeft={3}>
            Your terminal's font doesn't have Visor's icons. This installs one that does and
            switches this Terminal profile to it.
          </text>
        </box>
      ),
      run: () => {
        if (changing) return;

        setChanging(true);
        run(() => change().finally(() => setChanging(false)));
      },
    },
  ];
};
