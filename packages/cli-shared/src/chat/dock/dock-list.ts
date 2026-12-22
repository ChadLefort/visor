import type { CliColor } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import type { Hint } from '../window/Hints';

export type DockCell = { text: string; color?: CliColor; bold?: boolean; lit?: boolean };

export type DockAction = { label: string; color?: CliColor; run: () => void };

export type DockRow = {
  id: string;
  mark?: ReactNode;
  cells: readonly DockCell[];
  end?: readonly DockCell[];
  about?: DockCell;
  buttons?: readonly DockAction[];
  tips?: readonly Hint[];
  open?: () => void;
  keys?: Readonly<Record<string, () => void>>;
};

export type DockHeading = { heading: string; detail: string };

export type DockList = {
  id: string;
  title?: string;
  detail?: string;
  alert?: string;
  icon?: string;
  tone?: CliColor;
  note?: string;
  problem?: string;
  button?: { label: string; run: () => void };
  ask?: string;
  tips: readonly Hint[];
  rows: readonly (DockRow | DockHeading)[];
  long?: boolean;
  open: boolean;
};

export const OPENS: DockCell = { text: '▸', color: 'muted' };

export const dockRows = ({ rows }: DockList) => rows.filter((row) => 'id' in row);

export const dockPlace = (lists: readonly DockList[], id?: string) => {
  const rows = lists.flatMap((list) => dockRows(list).map((row) => ({ list, row })));

  const at = Math.max(
    0,
    rows.findIndex(({ row }) => row.id === id),
  );

  return { rows: rows.map(({ row }) => row), at, row: rows[at]?.row, list: rows[at]?.list };
};
