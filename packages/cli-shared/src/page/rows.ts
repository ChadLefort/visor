import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import type { ReactNode } from 'react';

export const INDENT = 3;

export type PageRow = {
  id: string;
  gap?: number;
  under?: boolean;
  start: ReactNode;
  end?: ReactNode;
  does?: string;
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

const turnMoves = ({ id, run, rows }: PageRow, open: boolean, folds: Folds): PaneMove[] => {
  const turn = () => folds.fold(id, !open);

  return [
    { key: 'l', label: (run || rows) && (open ? 'Less' : 'More'), run: turn },
    { key: 'right', run: turn },
  ];
};

const closeMoves = (id: string, folds: Folds, label?: string): PaneMove[] => {
  if (!folds.folded(id)) return [];

  const close = () => folds.fold(id, false);

  return [
    { key: 'h', label, run: close },
    { key: 'left', run: close },
    { key: 'esc', run: close },
  ];
};

const withAbove = (own: readonly PaneMove[], above: readonly PaneMove[]) => [
  ...own,
  ...above.filter(({ key }) => !own.some((move) => move.key === key)),
];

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
    const acts = row.moves ?? [];
    const own = canFold ? [...turnMoves(row, open, folds), ...closeMoves(row.id, folds)] : [];
    const inside = withAbove([...closeMoves(row.id, folds, 'Close'), ...acts], above);

    return [
      { row, depth: at, moves: withAbove([...own, ...acts], above), folds: canFold, open },
      ...(open && row.rows ? shownRows(row.rows, folds, inside, at + 1) : []),
    ];
  });

export const opens = ({ row, folds }: ShownRow) => folds || row.run !== undefined;

export const isStop = (shown: ShownRow) => opens(shown) || shown.row.moves !== undefined;
