import type { CliColor } from '@visor/cli-shared/theme/colors';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ReactNode } from 'react';

import { leaderMove, STEPS, writeMove } from '../keys/moves';
import type { PaneMove } from '../keys/moves';
import type { ChatState } from '../screen/store';

export type DockCell = { text: string; color?: CliColor; bold?: boolean; lit?: boolean };

type DockMove = PaneMove & { button?: CliColor };

export type DockButton = { label: string; hint: string; run: () => void; held?: boolean };

export const heldButton = (label: string, sayWhy: () => void): DockButton => ({
  label,
  hint: label,
  run: sayWhy,
  held: true,
});

export type DockRow = {
  id: string;
  mark?: ReactNode;
  cells: readonly DockCell[];
  end?: readonly DockCell[];
  about?: DockCell;
  moves: readonly DockMove[];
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
  button?: DockButton;
  ask?: string;
  rows: readonly (DockRow | DockHeading)[];
  long?: boolean;
  open: boolean;
};

export type DockContents = { approval?: DockButton; lists: readonly DockList[] };

export const CHECKLIST = 'checklist';
export const AGENT_LIST = 'agents';

export const dockOpens = (opens: boolean, tall: boolean, chosen?: boolean) =>
  chosen ?? (tall && opens);

export const OPENS: DockCell = { text: '▸', color: 'muted' };

export const dockRows = ({ rows }: DockList) => rows.filter((row) => 'id' in row);

export const hasRows = (lists: readonly DockList[]) =>
  lists.some((list) => dockRows(list).length > 0);

export const dockPlace = (lists: readonly DockList[], id?: string) => {
  const rows = lists.flatMap((list) => dockRows(list).map((row) => ({ list, row })));

  const at = Math.max(
    0,
    rows.findIndex(({ row }) => row.id === id),
  );

  return { rows: rows.map(({ row }) => row), at, row: rows[at]?.row, list: rows[at]?.list };
};

export const rowButtons = ({ moves }: DockRow) =>
  moves.flatMap(({ button, label, run }) =>
    button && label && run ? [{ color: button, label, run }] : [],
  );

export const approvalButton = (ticket: Ticket, run: () => void): DockButton | undefined =>
  ticket.status === 'approval'
    ? { label: `Start ${stageNameOf(ticket, ticket.stage)}`, hint: 'Start', run }
    : undefined;

export const nextButton = (
  { approval, lists }: DockContents,
  { editing, selected }: Pick<ChatState, 'editing' | 'selected'>,
) => {
  if (editing) return undefined;

  return (
    approval ??
    dockPlace(lists, selected.dock).list?.button ??
    lists.find(({ button }) => button)?.button
  );
};

export const dockMoves = (dock: DockContents, state: ChatState): PaneMove[] => {
  const { row, list } = dockPlace(dock.lists, state.selected.dock);
  const next = nextButton(dock, state);

  return [
    STEPS,
    ...(row?.moves ?? []),
    ...(next && !next.held && next === list?.button
      ? [{ key: 'ctrl+y', label: next.hint, run: next.run }]
      : []),
    writeMove(state),
    leaderMove(state),
  ];
};
