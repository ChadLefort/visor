import type { Move } from '@visor/cli-shared/navigation/moves';
import type { changeOffers } from '@visor/shared/git/change-offers';
import { SIDE_NAMES } from '@visor/shared/git/change-offers';

import type { ChangedFile } from '../git/changed-files';
import { offerMoves } from '../git/git-moves';
import type { Git } from '../git/useGit';

type ChangeOffers = ReturnType<typeof changeOffers>;

export const hunkMoves = (git: Git, offers: ChangeOffers, hunk?: string): Move[] => {
  const offered = hunk === undefined ? undefined : offers.hunk(hunk);

  return offered ? offerMoves(git, offered) : [];
};

type FileMovesOptions = {
  git: Git;
  offers: ChangeOffers;
  side: ChangedFile['side'];
  turn: (side: ChangedFile['side']) => void;
};

export const wholeMoves = ({ git, offers, side, turn }: FileMovesOptions): Move[] => {
  const other = side === 'staged' ? 'unstaged' : 'staged';

  return [
    ...offerMoves(git, offers.file, 'a'),
    ...(offers.choosesSide
      ? [{ key: 'tab', label: SIDE_NAMES[other], run: () => turn(other) }]
      : []),
  ];
};
