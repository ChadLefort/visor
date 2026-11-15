import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { boardBacklog } from '@visor/shared/jira-boards';
import {
  boardColumns,
  boardLanes,
  boardProjects,
  type JiraBoard as BoardConfig,
  type JiraIssue,
  onLane,
  subtaskCards,
} from '@visor/shared/jira-panel';
import { call, errorText } from '@visor/ui/api';
import { JiraIcon } from '@visor/ui/BrandIcons';
import { IconButton } from '@visor/ui/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { listOf, listValue } from '@visor/ui/search-params';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Link2, RefreshCw } from 'lucide-react';
import { type FC, useEffect, useRef, useState } from 'react';
import { ToggleButton, Toolbar } from 'react-aria-components';
import { flushSync } from 'react-dom';

import { BoardColumn, BoardColumns } from '@/web/board/BoardColumn';
import { useCardHeights } from '@/web/board/card-heights';
import { useDashboardPart } from '@/web/data/dashboard';
import { linkedTicketKeys } from '@/web/panels/LinkedItems';
import { PageTabs } from '@/web/panels/PageTabs';
import { FilterChips, FilterSelect } from '@/web/shared/filters/FilterChips';
import { ClearFilters } from '@/web/shared/filters/FilterMenu';
import { valueOptions } from '@/web/shared/filters/filters';
import { PageSearch } from '@/web/shared/filters/PageSearch';
import { useTypedFilter } from '@/web/shared/filters/useTypedFilter';
import { useWindowLayout } from '@/web/shared/layout/useWindowLayout';

import { showBacklog, useBacklogShown } from './board-choice';
import { useRereadBoard } from './board-queries';
import {
  boardKey,
  type BoardShape,
  FIRST_BOARD,
  rememberBoard,
  rememberCardHeights,
  useBoardShape,
} from './board-shape';
import { BoardPicker } from './BoardPicker';
import { usePendingIssueChanges } from './issue-changes';
import {
  BacklogCountBone,
  BoardFilterBones,
  JiraBoardSkeleton,
  SearchSkeleton,
} from './JiraSkeletons';
import { type JiraBoardColumn, JiraStack } from './JiraStack';
import { JiraStatus, JiraStatusDot } from './JiraStatus';
import { PersonAvatar } from './PersonAvatar';
import {
  BOARD_ISSUES_KEY,
  issueOptions,
  issues,
  searchOptions,
  transitionsOptions,
} from './queries';
import { reachableStatuses } from './reachable';
import type { JiraSearch } from './search';
import { useBoardIssuesOptions, useBoardSubtasksOptions } from './useBoardIssues';
import { useJiraBoard } from './useJiraBoard';
import '@/web/local-tasks/assets/board.css';
import '@/web/panels/assets/panels.css';
import './assets/jira.css';

const ROUTE = '/_workspace/jira/';
const UNASSIGNED = 'Unassigned';

// The board's own columns, each with the statuses Visor shows, as Jira lays them out, without the
// one that's hidden.
const columnsOf = (board: BoardConfig, hidden?: string): JiraBoardColumn[] =>
  boardColumns(board).flatMap(({ name, lanes }) =>
    name === hidden ? [] : [{ title: name, lanes }],
  );

// The status dot a column's heading shows: its first status's.
const ColumnHeading: FC<{ column: JiraBoardColumn }> = ({ column }) => (
  <>
    <JiraStatusDot status={column.lanes[0]?.name ?? column.title} />
    {column.title}
  </>
);

// The board's backlog column and how many of the filtered issues it holds, while it has one.
const useBacklog = (board: BoardConfig, issues: JiraIssue[]) => {
  const shown = useBacklogShown(board);
  const column = boardBacklog(board);

  if (!column) return undefined;

  const lanes = boardLanes(board).filter((lane) => lane.column === column);
  const holds = (issue: JiraIssue) => lanes.some((lane) => onLane(board, lane, issue));

  return {
    column,
    shown,
    holds,
    count: issues.filter(holds).length,
    onShow: (next: boolean) => showBacklog(board, next),
  };
};

type Backlog = NonNullable<ReturnType<typeof useBacklog>>;

// Moves an issue with the transition that leads to the lane, showing it there straight away.
const useMoveIssue = () => {
  const client = useQueryClient();
  const options = useBoardIssuesOptions();

  return useMutation({
    retry: false,
    mutationFn: async ({ issue, status }: { issue: JiraIssue; status: string }) => {
      const transitions = await client.fetchQuery(transitionsOptions(issue.key, issue.status));
      const transition = transitions.find((item) => item.status === status);

      if (!transition) throw new Error(`Jira has no move from ${issue.status} to ${status}.`);

      return call(
        issues[':key'].transitions.$post({
          param: { key: issue.key },
          json: { id: transition.id },
        }),
      );
    },
    onMutate: ({ issue, status }) => {
      // The board's sub-tasks sit under its key, so a sub-task's card moves too.
      client.setQueriesData<JiraIssue[]>({ queryKey: options.queryKey }, (issues) =>
        // Until Jira answers, the card goes by its new status's name.
        issues?.map(({ statusId, ...item }) =>
          item.key === issue.key
            ? { ...item, status }
            : { ...item, ...(statusId ? { statusId } : {}) },
        ),
      );
    },
    // The card goes back to its lane when the board reloads below; the toast says why. No Try
    // again: the move reads its transition from the status the card had, which may have changed.
    onError: (error, { issue, status }) =>
      toast.error(`Couldn't move ${issue.key} to ${status}`, { error }),
    onSettled: (_result, _error, { issue }) => {
      void client.invalidateQueries({ queryKey: BOARD_ISSUES_KEY });
      void client.invalidateQueries({ queryKey: issueOptions(issue.key).queryKey });
    },
  });
};

const IssueRow: FC<{ issue: JiraIssue; linked: boolean }> = ({ issue, linked }) => (
  <li>
    <Link
      className="page-row"
      {...{ [VIM.item]: true }}
      to="/jira/$key"
      params={{ key: issue.key }}
    >
      <span className="mono jira-row-key">{issue.key}</span>
      <span className="page-row-main">
        <span className="page-row-title">{issue.summary}</span>
        <span className="page-row-meta">
          <span>{issue.assignee?.name ?? UNASSIGNED}</span>
          {issue.priority && <span>{issue.priority}</span>}
          <span>updated {relativeTime(issue.updated)}</span>
        </span>
      </span>
      <span className="page-row-side">
        {linked && <Link2 size={15} aria-label="Linked to a chat" />}
        <JiraStatus status={issue.status} category={issue.statusCategory} />
      </span>
    </Link>
  </li>
);

const chipName = (person: JiraIssue['assignee']) =>
  person ? (person.name.split(' ')[0] ?? person.name) : UNASSIGNED;

const boardPeople = (issues: JiraIssue[]) =>
  [...new Map(issues.map((issue) => [issue.assignee?.accountId ?? '', issue.assignee]))].sort(
    ([, a], [, b]) => (a?.name ?? '~').localeCompare(b?.name ?? '~'),
  );

type BoardFilter = { assignees: string[]; types: ReadonlySet<string>; filter: string };

const filterBoard = (issues: JiraIssue[], { assignees, types, filter }: BoardFilter) =>
  issues.filter(
    (issue) =>
      (!assignees.length || assignees.includes(issue.assignee?.accountId ?? '')) &&
      (!types.size || types.has(issue.type)) &&
      `${issue.key} ${issue.parent?.key ?? ''} ${issue.summary}`
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );

// Every filter lives in the address, replaced as it changes, so it's still set after an issue.
const useJiraSearch = () => {
  const search = useSearch({ from: ROUTE });
  const navigate = useNavigate({ from: '/jira/' });

  const change = (next: Partial<JiraSearch>) => {
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  };

  return [search, change] as const;
};

const useBoard = (search: JiraSearch, change: (next: Partial<JiraSearch>) => void) => {
  const { tab } = search;
  const assignees = listOf(search.people);
  const chosenTypes = listOf(search.type);
  const text = useTypedFilter(search.q ?? '', (next) => change({ q: next || undefined }));
  const filter = text.text;
  const board = useQuery({ ...useBoardIssuesOptions(), enabled: tab !== 'search' });
  const subtasks = useQuery({ ...useBoardSubtasksOptions(), enabled: tab !== 'search' });
  const lanes = useJiraBoard();
  const move = useMoveIssue();
  const pending = usePendingIssueChanges();
  const issues = pending(board.data ?? []);
  // Sub-tasks after the board's issues, as cards only where they've left their parent's column.
  const all = [...issues, ...subtaskCards(lanes, issues, pending(subtasks.data ?? []))];
  const shown = filterBoard(all, { assignees, types: new Set(chosenTypes), filter });
  const backlog = useBacklog(lanes, shown);
  const hidden = backlog?.shown === false ? backlog : undefined;
  // What the board shows, so its people and types leave a hidden backlog out. Someone chosen stays,
  // so a choice the board can't show can still be let go.
  const onBoard = hidden ? all.filter((issue) => !hidden.holds(issue)) : all;
  const chosen = all.filter((issue) => assignees.includes(issue.assignee?.accountId ?? ''));

  return {
    filter,
    setFilter: text.change,
    assignees,
    setAssignees: (next: string[]) => change({ people: listValue(next) }),
    type: chosenTypes,
    setType: (next: string[]) => change({ type: listValue(next) }),
    board,
    subtasks,
    // The board reads its sub-tasks after its issues, and shows once it has both, so their cards
    // never arrive on a board already drawn.
    loading: board.isPending || (board.isSuccess && subtasks.isPending),
    // Every issue a card can be, for finding the one moved.
    movable: [...(board.data ?? []), ...(subtasks.data ?? [])],
    move,
    people: boardPeople([...onBoard, ...chosen]),
    // The types the other filters leave, so each one says how many it would show.
    types: valueOptions(
      filterBoard(onBoard, { assignees, types: new Set(), filter }),
      (issue) => issue.type,
    ),
    shown,
    backlog,
    // The column the board leaves out, while its backlog is hidden.
    hidden: hidden?.column,
  };
};

type BoardState = ReturnType<typeof useBoard>;

// The board as it loaded: how many cards each column shows, and its filters.
const loadedShape = (lanes: BoardConfig, board: BoardState): BoardShape | undefined =>
  board.board.data && {
    columns: Object.fromEntries(
      columnsOf(lanes, board.hidden).map((column) => [
        column.title,
        board.shown.filter((issue) => column.lanes.some((lane) => onLane(lanes, lane, issue)))
          .length,
      ]),
    ),
    people: board.people.map(([, person]) => chipName(person)),
    types: board.types.length > 1 || board.type.length > 0,
    backlog: board.backlog?.count ?? 0,
  };

// The board as this device last saw it, kept again whenever it loads, for the next skeleton.
const useBoardShapes = (board: BoardState) => {
  const lanes = useJiraBoard();
  const key = boardKey(lanes);
  const loaded = loadedShape(lanes, board);

  useEffect(() => {
    if (loaded) rememberBoard(key, loaded);
  }, [key, loaded]);

  return { shape: useBoardShape(key), columns: columnsOf(lanes, board.hidden) };
};

const useJiraView = () => {
  const [params, change] = useJiraSearch();
  const { tab, search = '' } = params;
  const linkedKeys = new Set(useDashboardPart(linkedTicketKeys).data);
  const board = useBoard(params, change);
  const { shape, columns } = useBoardShapes(board);

  const results = useQuery({
    ...searchOptions(search),
    enabled: tab === 'search' && Boolean(search),
  });

  const linked = (issue: JiraIssue) => linkedKeys.has(issue.key);

  return {
    ...board,
    tab,
    search,
    // A new search starts with all its results' statuses.
    setSearch: (next: string) => change({ search: next || undefined, status: undefined }),
    status: listOf(params.status),
    setStatus: (next: string[]) => change({ status: listValue(next) }),
    clearFilters: () => change({ type: undefined, people: undefined }),
    results,
    linked,
    query: tab === 'search' ? results : board.board,
    shape,
    columns,
  };
};

type JiraViewState = ReturnType<typeof useJiraView>;

// The configured board, filterable to you or anyone on it, and search across its projects.
export const JiraView: FC = () => {
  const view = useJiraView();

  useRereadBoard(useJiraBoard().id);

  const { tab, query, results, search, linked } = view;

  useWindowLayout(tab === 'search' ? undefined : 'jira-board');

  return (
    <section
      className={`page page-wide jira-page${tab === 'search' ? '' : ' jira-page-board'}`}
      aria-labelledby="jira-title"
    >
      <JiraHeader
        tab={tab}
        search={search}
        onSearch={view.setSearch}
        filter={view.filter}
        onFilter={view.setFilter}
        fetching={query.isFetching}
        onRefresh={() => {
          void query.refetch();
        }}
      />
      <JiraToolbar view={view} />
      {tab === 'search' && query.isFetching && !query.data && <SearchSkeleton />}
      {query.error && (
        <ErrorNotice
          retry={() => {
            void query.refetch();
          }}
        >
          {errorText(query.error)}
        </ErrorNotice>
      )}
      {tab !== 'search' && <BoardArea view={view} />}
      {tab === 'search' && (
        <SearchResults
          search={search}
          issues={results.data}
          linked={linked}
          status={view.status}
          onStatus={view.setStatus}
        />
      )}
    </section>
  );
};

// The board's columns: their skeleton until the issues and sub-tasks are both read, then the board.
const BoardArea: FC<{ view: JiraViewState }> = ({ view }) => {
  const { board, subtasks, loading } = view;

  return (
    <>
      {loading && (
        <JiraBoardSkeleton
          columns={view.columns.map((column) => ({
            title: column.title,
            heading: <ColumnHeading column={column} />,
          }))}
          shape={view.shape}
        />
      )}
      {!board.error && subtasks.error && (
        <ErrorNotice
          retry={() => {
            void subtasks.refetch();
          }}
        >
          {errorText(subtasks.error)}
        </ErrorNotice>
      )}
      {board.data && !loading && (
        <JiraBoard
          issues={view.movable}
          shown={view.shown}
          hidden={view.hidden}
          linked={view.linked}
          move={view.move}
        />
      )}
    </>
  );
};

const JiraToolbar: FC<{ view: JiraViewState }> = ({ view }) => (
  // A pane of its own, so the tabs stay one of its controls rather than a pane apart.
  <Toolbar className="jira-toolbar" aria-label="Jira board" {...{ [VIM.pane]: true }}>
    <JiraTabs tab={view.tab} />
    {view.tab !== 'search' && (
      <BoardFilters
        reading={view.loading ? (view.shape ?? FIRST_BOARD) : undefined}
        backlog={view.backlog}
        people={view.people}
        assignees={view.assignees}
        onAssignees={view.setAssignees}
        types={view.types}
        type={view.type}
        onType={view.setType}
        onClear={view.clearFilters}
      />
    )}
  </Toolbar>
);

type JiraHeaderProps = {
  tab: JiraViewState['tab'];
  search: string;
  onSearch: (search: string) => void;
  filter: string;
  onFilter: (filter: string) => void;
  fetching: boolean;
  onRefresh: () => void;
};

type JiraSearchFieldProps = Pick<JiraHeaderProps, 'search' | 'onSearch'>;

const JiraSearchField: FC<JiraSearchFieldProps> = ({ search, onSearch }) => {
  const board = useJiraBoard();
  const [draft, setDraft] = useState<{ search: string; value: string }>();

  // Query navigation discards the draft without remounting the focused input.
  if (draft && draft.search !== search) {
    setDraft(undefined);
  }

  return (
    <PageSearch
      label="Search Jira"
      placeholder={`Search ${boardProjects(board)}, then press Enter`}
      value={draft?.value ?? search}
      onChange={(value) => setDraft({ search, value })}
      onSubmit={(value) => {
        const trimmed = value.trim();

        setDraft({ search, value: trimmed });
        onSearch(trimmed);
      }}
      onClear={() => onSearch('')}
    />
  );
};

const JiraHeader: FC<JiraHeaderProps> = ({
  tab,
  search,
  onSearch,
  filter,
  onFilter,
  fetching,
  onRefresh,
}) => {
  return (
    <header className="page-header">
      <div className="page-title">
        <JiraIcon size={24} colored />
        <h1 id="jira-title">Jira</h1>
        <BoardPicker />
      </div>
      <div className="page-actions">
        {tab === 'search' ? (
          <JiraSearchField search={search} onSearch={onSearch} />
        ) : (
          <PageSearch
            label="Filter the board"
            placeholder="Filter the board"
            value={filter}
            onChange={onFilter}
          />
        )}
        <IconButton label="Refresh" isDisabled={fetching} onPress={() => onRefresh()}>
          <RefreshCw size={17} className={fetching ? 'spin' : undefined} />
        </IconButton>
      </div>
    </header>
  );
};

const JiraTabs: FC<{ tab: JiraViewState['tab'] }> = ({ tab }) => (
  <PageTabs label="Jira views" current={tab ?? 'board'}>
    <Link
      className="segment"
      to="/jira"
      search={(previous) => ({ ...previous, tab: undefined })}
      activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
      aria-current={tab === 'search' ? undefined : 'page'}
    >
      Board
    </Link>
    <Link
      className="segment"
      to="/jira"
      search={(previous) => ({ ...previous, tab: 'search' })}
      activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
      aria-current={tab === 'search' ? 'page' : undefined}
    >
      Search
    </Link>
  </PageTabs>
);

// Shows or hides the board's backlog on this device, saying how many it holds while hidden. A board
// that snaps to its columns would keep the one it was on, so a shown backlog scrolls into view.
type BacklogToggleProps = {
  backlog: Backlog;
  /** The board is on its way, so the count is a bone as wide as the one it last had. */
  reading?: BoardShape;
};

const BacklogToggle: FC<BacklogToggleProps> = ({ backlog: { shown, count, onShow }, reading }) => (
  <ToggleButton
    className="filter-chip"
    isSelected={shown}
    onChange={(next) => {
      flushSync(() => onShow(next));

      if (next)
        document
          .querySelector('.jira-board > .board-column')
          ?.scrollIntoView({ block: 'nearest', inline: 'start' });
    }}
    aria-label={shown ? 'Backlog' : `Backlog, ${count} hidden`}
  >
    Backlog
    {!shown && reading && <BacklogCountBone count={reading.backlog} />}
    {!shown && !reading && <span className="filter-chip-count">{count}</span>}
  </ToggleButton>
);

type BoardFiltersProps = {
  /** While the board loads, the filters it had last time, as bones. */
  reading?: BoardShape;
  backlog?: Backlog;
  people: JiraViewState['people'];
  assignees: string[];
  onAssignees: (assignees: string[]) => void;
  types: JiraViewState['types'];
  type: string[];
  onType: (type: string[]) => void;
  onClear: () => void;
};

const BoardFilters: FC<BoardFiltersProps> = ({
  reading,
  backlog,
  people,
  assignees,
  onAssignees,
  types,
  type,
  onType,
  onClear,
}) => (
  <div className="jira-filters" role="group" aria-label="Board filters">
    {backlog && <BacklogToggle backlog={backlog} reading={reading} />}
    {reading && <BoardFilterBones shape={reading} />}
    {!reading && (
      <PeopleFilters
        people={people}
        assignees={assignees}
        onAssignees={onAssignees}
        types={types}
        type={type}
        onType={onType}
      />
    )}
    <ClearFilters active={type.length > 0 || assignees.length > 0} onClear={onClear} />
  </div>
);

type PeopleFiltersProps = Omit<BoardFiltersProps, 'reading' | 'backlog' | 'onClear'>;

const PeopleFilters: FC<PeopleFiltersProps> = ({
  people,
  assignees,
  onAssignees,
  types,
  type,
  onType,
}) => (
  <>
    <FilterSelect
      label="Issue type"
      all="All types"
      options={types}
      value={type}
      onChange={onType}
      clearable={false}
    />
    <span className="jira-filters-divider" aria-hidden="true" />
    {people.map(([id, person]) => (
      <ToggleButton
        key={id}
        className="filter-chip filter-chip-person"
        isSelected={assignees.includes(id)}
        onChange={(selected) =>
          onAssignees(selected ? [...assignees, id] : assignees.filter((item) => item !== id))
        }
        aria-label={person?.name ?? UNASSIGNED}
      >
        <PersonAvatar person={person} size={26} />
        <span className="filter-chip-name">{chipName(person)}</span>
      </ToggleButton>
    ))}
  </>
);

type JiraBoardProps = {
  issues: JiraIssue[];
  shown: JiraIssue[];
  /** A column left off, like a hidden backlog. */
  hidden?: string;
  linked: (issue: JiraIssue) => boolean;
  move: ReturnType<typeof useMoveIssue>;
};

// The card being dragged, and the statuses of a column it can be dropped into: those its
// transitions reach, or while they're read, every one but its own.
const useDragged = (issues: JiraIssue[]) => {
  const [key, setKey] = useState<string>();
  const issue = key === undefined ? undefined : issues.find((item) => item.key === key);

  const transitions = useQuery({
    ...transitionsOptions(issue?.key ?? '', issue?.status ?? ''),
    enabled: issue !== undefined,
  });

  return {
    onDrag: setKey,
    zonesOf: (column: JiraBoardColumn) =>
      issue &&
      reachableStatuses(
        column.lanes.map((lane) => lane.name),
        issue.status,
        transitions.data,
      ),
  };
};

const JiraBoard: FC<JiraBoardProps> = ({ issues, shown, hidden, linked, move }) => {
  const board = useJiraBoard();
  const dragged = useDragged(issues);

  const inColumn = (column: JiraBoardColumn) => (issue: JiraIssue) =>
    column.lanes.some((lane) => onLane(board, lane, issue));

  const columns = columnsOf(board, hidden);
  const drawn = useRef<HTMLDivElement>(null);

  // Kept for the next visit's skeleton, whose bones are then as tall as the cards.
  useCardHeights(drawn, (heights) =>
    rememberCardHeights(
      boardKey(board),
      Object.fromEntries(columns.map(({ title }, index) => [title, heights[index] ?? []])),
    ),
  );

  return (
    <BoardColumns ref={drawn} className="jira-board">
      {columns.map((column) => {
        const held = shown.filter(inColumn(column));

        return (
          <BoardColumn
            key={column.title}
            label={column.title}
            heading={<ColumnHeading column={column} />}
            count={held.length}
          >
            <JiraStack
              column={column}
              issues={held}
              linked={linked}
              pending={move.isPending}
              zones={dragged.zonesOf(column)}
              onDrag={dragged.onDrag}
              onMove={(key, status) => {
                const issue = issues.find((item) => item.key === key);

                if (issue && issue.status !== status) move.mutate({ issue, status });
              }}
            />
          </BoardColumn>
        );
      })}
    </BoardColumns>
  );
};

type SearchResultsProps = {
  search: string;
  issues?: JiraIssue[];
  linked: (issue: JiraIssue) => boolean;
  status: string[];
  onStatus: (status: string[]) => void;
};

// Results narrow by status, among the ones this search found.
const SearchResults: FC<SearchResultsProps> = ({ search, issues, linked, status, onStatus }) => {
  const board = useJiraBoard();
  const found = issues ?? [];
  const statuses = valueOptions(found, (issue) => issue.status);
  const chosen = status.filter((id) => statuses.some((option) => option.id === id));
  const wanted = new Set(chosen);
  const shown = wanted.size ? found.filter((issue) => wanted.has(issue.status)) : found;

  return (
    <>
      {!search && (
        <p className="page-empty">
          Search {boardProjects(board)} by words in a summary or description, or jump straight to a
          key.
        </p>
      )}
      {issues?.length === 0 && <p className="page-empty">No issues match “{search}”.</p>}
      {Boolean(found.length) && (
        <FilterChips
          label="Status"
          options={statuses}
          total={found.length}
          value={chosen}
          onChange={onStatus}
        />
      )}
      {Boolean(shown.length) && (
        <ul className="page-card page-rows" {...{ [VIM.list]: true }}>
          {shown.map((issue) => (
            <IssueRow key={issue.key} issue={issue} linked={linked(issue)} />
          ))}
        </ul>
      )}
    </>
  );
};
