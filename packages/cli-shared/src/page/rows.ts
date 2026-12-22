import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import type { ReactNode } from 'react';

export const INDENT = 3;

export type PageRow = {
  id: string;
  gap?: number;
  under?: boolean;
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
    const at = row.under ? depth + 1 : depth;
    const own = row.moves ?? [];
    const moves = [...own, ...above.filter(({ key }) => !own.some((move) => move.key === key))];
    const canFold = row.inside !== undefined || row.rows !== undefined;
    const open = canFold && (folded(row.id) ?? row.opened ?? false);

    return [
      { row, depth: at, moves, folds: canFold, open },
      ...(open && row.rows ? shownRows(row.rows, folded, moves, at + 1) : []),
    ];
  });

export const opens = ({ row, folds }: ShownRow) => folds || row.run !== undefined;

export const isStop = (shown: ShownRow) => opens(shown) || shown.row.moves !== undefined;
