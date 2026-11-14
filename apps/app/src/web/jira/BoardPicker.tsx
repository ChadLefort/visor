import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { JiraBoardSummary } from '@visor/shared/jira-boards';
import { errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Loading } from '@visor/ui/ui';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { deepActiveElement, pressMotion } from '@visor/ui/vim/keys';
import { focusPane } from '@visor/ui/vim/regions';
import { usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { VimMode } from '@visor/ui/vim/VimMode';
import { Check, ChevronDown } from 'lucide-react';
import { type FC, type KeyboardEvent, useState } from 'react';
import {
  DialogTrigger,
  GridList,
  GridListHeader,
  GridListItem,
  GridListSection,
  SearchField,
} from 'react-aria-components';

import { useSettings } from '@/web/settings/useSettings';

import { useRecentBoards } from './board-choice';
import { boardSearchOptions, useBoardList, useDefaultBoard, useOpenBoard } from './board-queries';
import { useJiraBoard } from './useJiraBoard';
import './assets/board-picker.css';

const RECENT = 3;

const NO_BOARDS = 'Jira has no boards you can see. Check your Jira access, or make one in Jira.';

const TYPES: Record<string, string> = { scrum: 'Scrum', kanban: 'Kanban', simple: 'Simple' };

const typeName = (type: string) => TYPES[type] ?? type;

type Group = { key: string; name: string; boards: JiraBoardSummary[] };

// Boards under their Jira project, in Jira's order; boards without one come last.
const groupBoards = (boards: JiraBoardSummary[]) => {
  const groups = new Map<string, Group>();

  for (const board of boards) {
    const key = board.project?.key ?? '';

    const group = groups.get(key) ?? {
      key,
      name: board.project?.name ?? 'Other boards',
      boards: [],
    };

    group.boards.push(board);
    groups.set(key, group);
  }

  return [...groups.values()].sort((a, b) => Number(!a.key) - Number(!b.key));
};

const matches = (board: JiraBoardSummary, query: string) =>
  `${board.name} ${board.project?.key ?? ''} ${board.project?.name ?? ''}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());

type BoardRowProps = {
  id: string;
  board: JiraBoardSummary;
  current: boolean;
  isDefault: boolean;
  /** Recent rows name the project, since they're not under it. */
  project: boolean;
  busy: boolean;
  onDefault: (id: number) => void;
};

const BoardRow: FC<BoardRowProps> = ({
  id,
  board,
  current,
  isDefault,
  project,
  busy,
  onDefault,
}) => (
  <GridListItem
    id={id}
    className="jira-board-row"
    textValue={board.name}
    aria-label={`${board.name}${current ? ', current board' : ''}${isDefault ? ', default' : ''}`}
  >
    <span className="jira-board-tick" aria-hidden="true">
      {current && <Check size={16} />}
    </span>
    <span className="jira-board-name">{board.name}</span>
    {isDefault ? (
      <span className="badge">Default</span>
    ) : (
      <Button
        className="text-button jira-board-set-default"
        isDisabled={busy}
        aria-label={`Set ${board.name} as default`}
        onPress={() => onDefault(board.id)}
      >
        Set as default
      </Button>
    )}
    <span className="jira-board-meta">
      {project && board.project ? `${board.project.key} · ` : ''}
      {typeName(board.type)}
    </span>
  </GridListItem>
);

type BoardListProps = { onPicked: () => void; onClose: () => void };

// Every board while the list is all of them; past Jira's first pages, a search asks Jira.
const useBoardSearch = (query: string) => {
  const list = useBoardList();
  const [typed] = useDebouncedValue(query.trim(), { wait: 200 });
  const remote = list.data?.complete === false && Boolean(query.trim());

  const found = useQuery({
    ...boardSearchOptions(typed),
    enabled: remote && Boolean(typed),
    placeholderData: keepPreviousData,
  });

  return { list, found, boards: remote ? (found.data ?? []) : (list.data?.boards ?? []) };
};

const useBoardPicker = (onPicked: () => void) => {
  const [query, setQuery] = useState('');
  const { list, found, boards: searched } = useBoardSearch(query);
  const settings = useSettings(false).data?.settings;
  const recent = useRecentBoards();
  const open = useOpenBoard();
  const setDefault = useDefaultBoard();
  const boards = list.data?.boards ?? [];
  const defaultId = settings?.jiraBoard.id;
  const shown = searched.filter((board) => matches(board, query));

  // Recent picks on this device, then the default, while nothing is searched for.
  const recentBoards = query
    ? []
    : [...new Set([...recent, ...(defaultId ? [defaultId] : [])])]
        .flatMap((id) => boards.find((board) => board.id === id) ?? [])
        .slice(0, RECENT);

  return {
    query,
    setQuery,
    list,
    defaultId,
    recentBoards,
    groups: groupBoards(shown),
    none: list.data?.boards.length === 0,
    empty: Boolean(list.data?.boards.length) && !found.isFetching && !shown.length,
    searchError: found.error,
    busy: open.isPending || setDefault.isPending,
    error: open.error ?? setDefault.error,
    pick: (id: number) => open.mutate(id, { onSuccess: onPicked }),
    setDefault: (id: number) => setDefault.mutate(id),
  };
};

// The prompt's keys that move through the boards. Home and End only as the picker keys play gg
// and G, since typed ones move the text cursor.
const BOARD_MOTIONS = new Map<string, 'down' | 'first' | 'last'>([
  ['ArrowDown', 'down'],
  ['Home', 'first'],
  ['End', 'last'],
]);

// The boards are the pane below the prompt, so its down arrow, and Vim's j, gg, G or Ctrl+J played
// as keys, land on a board as Ctrl+J does from normal mode, past the section headers that are rows
// too. The rest of a count, or gg and G, then play on the board, as they would in the palette.
const intoBoards = (event: KeyboardEvent<HTMLInputElement>) => {
  const motion = BOARD_MOTIONS.get(event.key);

  if (!motion || (motion !== 'down' && event.nativeEvent.isTrusted)) return;

  const onBoard = deepActiveElement()?.closest('.jira-board-list [role="row"]');

  if (!onBoard) {
    if (!focusPane(event.currentTarget, 'down')) return;

    event.preventDefault();

    if (motion === 'down') return;
  }

  pressMotion(deepActiveElement, { motion });
};

type BoardSearchProps = { query: string; onChange: (query: string) => void; onClose: () => void };

// A picker's prompt and a pane of its own, as the palette's is, so Ctrl+J goes on to the boards.
const BoardSearch: FC<BoardSearchProps> = ({ query, onChange, onClose }) => {
  const isMobile = useIsMobile();
  const keys = usePickerKeys({ onClose });

  return (
    <SearchField
      className="picker-search field-ring"
      aria-label="Find a board"
      value={query}
      onChange={onChange}
      // Focusing it would interrupt a phone's sheet as it slides in.
      autoFocus={!isMobile}
      {...{ [VIM.pane]: true, [VIM.mode]: keys.mode }}
    >
      <Input
        placeholder="Find a board"
        onKeyDownCapture={keys.onKeyDownCapture}
        onFocusCapture={keys.onFocusCapture}
        onKeyDown={intoBoards}
        {...{ [VIM.paneFocus]: true }}
      />
      <VimMode mode={keys.mode} />
    </SearchField>
  );
};

const BoardList: FC<BoardListProps> = ({ onPicked, onClose }) => {
  const current = useJiraBoard().id;
  const picker = useBoardPicker(onPicked);

  const row = (section: string, board: JiraBoardSummary, project: boolean) => (
    <BoardRow
      key={`${section}:${board.id}`}
      id={`${section}:${board.id}`}
      board={board}
      current={board.id === current}
      isDefault={board.id === picker.defaultId}
      project={project}
      busy={picker.busy}
      onDefault={picker.setDefault}
    />
  );

  return (
    <>
      <BoardSearch query={picker.query} onChange={picker.setQuery} onClose={onClose} />
      {picker.list.isPending && <Loading label="Reading boards" rows={4} />}
      {picker.list.error && (
        <ErrorNotice retry={() => void picker.list.refetch()}>
          {errorText(picker.list.error)}
        </ErrorNotice>
      )}
      {picker.error && <ErrorNotice>{errorText(picker.error)}</ErrorNotice>}
      {picker.searchError && <ErrorNotice>{errorText(picker.searchError)}</ErrorNotice>}
      {picker.none && <p className="picker-note">{NO_BOARDS}</p>}
      {picker.empty && <p className="picker-note">No boards match “{picker.query}”.</p>}
      {Boolean(picker.groups.length) && (
        <GridList
          className="jira-board-list"
          aria-label="Boards"
          aria-busy={picker.busy || undefined}
          onAction={(key) => {
            const id = Number(String(key).split(':')[1]);

            if (!picker.busy) picker.pick(id);
          }}
        >
          {Boolean(picker.recentBoards.length) && (
            <GridListSection className="jira-board-section" aria-label="Recent">
              <GridListHeader className="jira-board-group">Recent</GridListHeader>
              {picker.recentBoards.map((board) => row('recent', board, true))}
            </GridListSection>
          )}
          {picker.groups.map((group) => (
            <GridListSection
              key={group.key || 'other'}
              className="jira-board-section"
              aria-label={group.name}
            >
              <GridListHeader className="jira-board-group">
                {group.name}
                {group.key && <span className="mono">{group.key}</span>}
              </GridListHeader>
              {group.boards.map((board) => row(group.key || 'other', board, false))}
            </GridListSection>
          ))}
        </GridList>
      )}
    </>
  );
};

/** The board's name beside Jira in the header; it opens every board to pick from. */
export const BoardPicker: FC = () => {
  const board = useJiraBoard();
  const [open, setOpen] = useState(false);

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button className="jira-board-chip" aria-label={`Board: ${board.name}. Switch board`}>
        <span className="jira-board-chip-name">{board.name}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Boards"
        className="run-actions-popover jira-board-popover"
        placement="bottom start"
        dialogClassName="picker-dialog jira-board-dialog"
      >
        <BoardList onPicked={() => setOpen(false)} onClose={() => setOpen(false)} />
      </ResponsivePopover>
    </DialogTrigger>
  );
};
