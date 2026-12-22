import type { GitAction, GitStatus } from '@visor/shared/git/git';
import { useState } from 'react';

import type { ChangedFile } from './changed-files';

type Picks = { side: ChangedFile['side']; paths: string[] };

const isThere = (status: GitStatus, side: Picks['side'], path: string) =>
  status[side].some((file) => file.path === path);

const toggled = (picks: Picks | undefined, { side, file }: ChangedFile): Picks => {
  const paths = picks?.side === side ? picks.paths : [];

  return {
    side,
    paths: paths.includes(file.path)
      ? paths.filter((path) => path !== file.path)
      : [...paths, file.path],
  };
};

export const usePicks = (status?: GitStatus) => {
  const [chosen, setChosen] = useState<Picks>();

  const paths =
    chosen && status ? chosen.paths.filter((path) => isThere(status, chosen.side, path)) : [];

  return {
    picks: chosen && paths.length ? { side: chosen.side, paths } : undefined,
    isPicked: ({ side, file }: ChangedFile) => chosen?.side === side && paths.includes(file.path),
    pick: (file: ChangedFile) => setChosen((picks) => toggled(picks, file)),
    clearPicks: () => setChosen(undefined),
    dropPicks: (action: GitAction) => {
      if (!('selection' in action) || !('paths' in action.selection)) return;

      const { paths: acted } = action.selection;

      setChosen(
        (picks) =>
          picks && { ...picks, paths: picks.paths.filter((path) => !acted.includes(path)) },
      );
    },
  };
};
