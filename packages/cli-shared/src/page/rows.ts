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

export type Folds = {
  folded: (id: string) => boolean | undefined;
  fold: (id: string, open: boolean) => void;
};

const foldMoves = ({ id, run, rows }: PageRow, open: boolean, folds: Folds): PaneMove[] => {
  const more = () => folds.fold(id, true);
  const less = () => folds.fold(id, false);

  if (!open) {
    return [
      { key: 'l', label: rows && 'More', run: more },
      { key: 'right', run: more },
    ];
  }

  if (!folds.folded(id)) return [];

  return [
    { key: 'h', label: run && 'Close', run: less },
    { key: 'left', run: less },
    { key: 'esc', run: less },
  ];
};

export const shownRows = (
  rows: readonly PageRow[],
  folds: Folds,
  above: readonly PaneMove[] = [],
  depth = 0,
): ShownRow[] =>
  rows.flatMap((row) => {
    const at = row.under ? depth + 1 : depth;
    const canFold = row.inside !== undefined || row.rows !== undefined;
    const open = canFold && (folds.folded(row.id) ?? row.opened ?? false);
    const own = [...(canFold ? foldMoves(row, open, folds) : []), ...(row.moves ?? [])];
    const moves = [...own, ...above.filter(({ key }) => !own.some((move) => move.key === key))];

    return [
      { row, depth: at, moves, folds: canFold, open },
      ...(open && row.rows ? shownRows(row.rows, folds, moves, at + 1) : []),
    ];
  });

export const opens = ({ row, folds }: ShownRow) => folds || row.run !== undefined;

export const isStop = (shown: ShownRow) => opens(shown) || shown.row.moves !== undefined;
