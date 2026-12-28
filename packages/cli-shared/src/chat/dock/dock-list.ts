import { STEPS } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ReactNode } from 'react';

import { leaderMove, writeMove } from '../keys/moves';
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
  notice?: string;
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

  const found = rows.findIndex(({ row }) => row.id === id);
  const at = Math.max(0, found);

  return {
    rows: rows.map(({ row }) => row),
    at,
    row: rows[at]?.row,
    list: rows[at]?.list,
    moved: id !== undefined && found < 0,
  };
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
  { editing, pane, selected }: Pick<ChatState, 'editing' | 'pane' | 'selected'>,
) => {
  if (editing) return undefined;

  const { list, moved } = dockPlace(lists, selected.dock);

  if (approval || (moved && pane === 'dock')) return approval;

  return list?.button ?? lists.find(({ button }) => button)?.button;
};

const rowMoves = (
  { row, moved }: ReturnType<typeof dockPlace>,
  { select }: ChatState,
): readonly PaneMove[] => {
  if (!row || !moved) return row?.moves ?? [];

  const run = () => select('dock', row.id);

  return [{ key: 'enter', label: 'Select', run }, ...row.moves.map(({ key }) => ({ key, run }))];
};

export const dockMoves = (dock: DockContents, state: ChatState): PaneMove[] => {
  const place = dockPlace(dock.lists, state.selected.dock);
  const next = nextButton(dock, state);

  return [
    STEPS,
    ...rowMoves(place, state),
    ...(next && !next.held && next === place.list?.button
      ? [{ key: 'ctrl+y', label: next.hint, run: next.run }]
      : []),
    writeMove(state),
    leaderMove(state),
  ];
};
