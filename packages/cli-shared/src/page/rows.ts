import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import type { ReactNode } from 'react';

export type PageRow = {
  id: string;
  spaced?: boolean;
  start: ReactNode;
  end?: ReactNode;
  run?: () => void;
  press?: () => void;
  inside?: ReactNode;
  rows?: readonly PageRow[];
  opened?: boolean;
  moves?: readonly PaneMove[];
};

export type ShownRow = {
  row: PageRow;
  depth: number;
  moves: readonly PaneMove[];
  folds: boolean;
  open: boolean;
};

type Folded = (id: string) => boolean | undefined;

export const shownRows = (
  rows: readonly PageRow[],
  folded: Folded,
  above: readonly PaneMove[] = [],
  depth = 0,
): ShownRow[] =>
  rows.flatMap((row) => {
    const moves = [...(row.moves ?? []), ...above];
    const canFold = row.inside !== undefined || row.rows !== undefined;
    const open = canFold && (folded(row.id) ?? row.opened ?? false);

    return [
      { row, depth, moves, folds: canFold, open },
      ...(open && row.rows ? shownRows(row.rows, folded, moves, depth + 1) : []),
    ];
  });

export const isStop = ({ row, folds }: ShownRow) => folds || row.run !== undefined;
