import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { linkedTicketKeys } from '@visor/shared/home/dashboard';
import { assigneeId, boardHolds, boardPeople, boardTypes } from '@visor/shared/jira/board-filter';
import { boardBacklog } from '@visor/shared/jira/jira-boards';
import {
  boardColumns,
  boardLanes,
  boardProjects,
  onLane,
  subtaskCards,
} from '@visor/shared/jira/jira-panel';
import type { JiraBoard as BoardConfig, JiraIssue } from '@visor/shared/jira/jira-panel';
import { reachableStatuses } from '@visor/shared/jira/jira-reachable';
import { RefreshButton } from '@visor/ui/controls/controls';
import { relativeTime } from '@visor/ui/display-time';
import { listOf, listValue } from '@visor/ui/search-params';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { ToggleButton } from 'react-aria-components';
import { flushSync } from 'react-dom';

import { useDashboardPart } from '~/web/data/dashboard';
import { PageBar } from '~/web/panels/PageBar';
import { PageTabs } from '~/web/panels/PageTabs';
import { FilterMenu } from '~/web/shared/filters/FilterMenu';
import { valueOptions, worthChoosing } from '~/web/shared/filters/filters';
import { PageFilter } from '~/web/shared/filters/PageFilter';
import { PageSearch } from '~/web/shared/filters/PageSearch';
import { useTypedFilter } from '~/web/shared/filters/useTypedFilter';
import { useElementSize } from '~/web/shared/layout/useElementSize';
import { useWindowLayout } from '~/web/shared/layout/useWindowLayout';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { showBacklog, useBacklogShown } from './board-choice';
import { useRereadBoard } from './board-queries';
import { boardKey, FIRST_BOARD, rememberBoard, UNASSIGNED, useBoardShape } from './board-shape';
import type { BoardShape } from './board-shape';
import { BoardColumn, BoardColumns } from './BoardColumn';
import { BoardPicker } from './BoardPicker';
import { statusChange, usePendingIssueChanges, useStatusMoves } from './issue-changes';
import { AssigneeBones, JiraBoardSkeleton, SearchSkeleton } from './JiraSkeletons';
import { JiraStack } from './JiraStack';
import type { JiraBoardColumn } from './JiraStack';
import { JiraStatus, JiraStatusDot } from './JiraStatus';
import { PersonAvatar } from './PersonAvatar';
import { searchOptions, transitionsOptions } from './queries';
import type { JiraSearch } from './search';
import { useBoardIssuesOptions, useBoardSubtasksOptions } from './useBoardIssues';
import { useJiraBoard } from './useJiraBoard';
import './assets/board.css';
import '~/web/panels/assets/panels.css';
import './assets/jira.css';

const ROUTE = '/_workspace/jira/';

const columnsOf = (board: BoardConfig, hidden?: string): JiraBoardColumn[] =>
  boardColumns(board).flatMap(({ name, lanes }) =>
    name === hidden ? [] : [{ title: name, lanes }],
  );

const ColumnHeading: FC<{ column: JiraBoardColumn }> = ({ column }) => (
  <>
    <JiraStatusDot status={column.lanes[0]?.name ?? column.title} />
    {column.title}
  </>
);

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
  const chosenTypes = listOf(search.type);
  const text = useTypedFilter(search.q ?? '', (next) => change({ q: next || undefined }));
  const filter = text.text;
  const board = useQuery({ ...useBoardIssuesOptions(), enabled: tab !== 'search' });
  const subtasks = useQuery({ ...useBoardSubtasksOptions(), enabled: tab !== 'search' });
  const lanes = useJiraBoard();
  const move = useStatusMoves();
  const pending = usePendingIssueChanges();
  const issues = pending(board.data ?? []);
  const all = [...issues, ...subtaskCards(lanes, issues, pending(subtasks.data ?? []))];

  const assignees = listOf(search.people).filter((id) =>
    all.some((issue) => assigneeId(issue) === id),
  );

  const narrowing = { text: filter, people: assignees, types: chosenTypes };
  const shown = all.filter((issue) => boardHolds(issue, narrowing));
  const backlog = useBacklog(lanes, shown);
  const hidden = backlog?.shown === false ? backlog : undefined;
  const onBoard = hidden ? all.filter((issue) => !hidden.holds(issue)) : all;
  const chosen = all.filter((issue) => assignees.includes(assigneeId(issue)));

  return {
    filter,
    setFilter: text.change,
    assignees,
    setAssignees: (next: string[]) => change({ people: listValue(next) }),
    type: chosenTypes,
    setType: (next: string[]) => change({ type: listValue(next) }),
    clearFilters: () => change({ type: undefined, people: undefined }),
    board,
    subtasks,
    loading: board.isPending || (board.isSuccess && subtasks.isPending),
    movable: [...(board.data ?? []), ...(subtasks.data ?? [])],
    move,
    people: boardPeople([...onBoard, ...chosen]),
    types: boardTypes(onBoard, narrowing).map(({ name, count }) => ({
      id: name,
      label: name,
      count,
    })),
    shown,
    backlog,
    hidden: hidden?.column,
  };
};

type BoardState = ReturnType<typeof useBoard>;

const loadedShape = (lanes: BoardConfig, board: BoardState): BoardShape | undefined =>
  board.board.data && {
    columns: Object.fromEntries(
      columnsOf(lanes, board.hidden).map((column) => [
        column.title,
        board.shown.filter((issue) => column.lanes.some((lane) => onLane(lanes, lane, issue)))
          .length,
      ]),
    ),
    people: board.people.map(({ person }) => chipName(person)),
  };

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
    setSearch: (next: string) => change({ search: next || undefined, status: undefined }),
    status: listOf(params.status),
    setStatus: (next: string[]) => change({ status: listValue(next) }),
    statuses: valueOptions(results.data ?? [], (issue) => issue.status),
    results,
    linked,
    query: tab === 'search' ? results : board.board,
    shape,
    columns,
  };
};

type JiraViewState = ReturnType<typeof useJiraView>;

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
      <JiraHeader view={view} />
      {tab === 'search' && query.isFetching && !query.data && <SearchSkeleton />}
      {query.error && <QueryErrorNotice query={query} />}
      {tab !== 'search' && <BoardArea view={view} />}
      {tab === 'search' && (
        <SearchResults search={search} issues={results.data} linked={linked} status={view.status} />
      )}
    </section>
  );
};

const BoardArea: FC<{ view: JiraViewState }> = ({ view }) => {
  const { board, subtasks, loading } = view;
  const lanes = useJiraBoard();

  return (
    <>
      {loading && (
        <JiraBoardSkeleton
          board={lanes}
          columns={view.columns.map((column) => ({
            title: column.title,
            heading: <ColumnHeading column={column} />,
          }))}
          shape={view.shape}
        />
      )}
      {!board.error && subtasks.error && <QueryErrorNotice query={subtasks} />}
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

type JiraSearchFieldProps = {
  search: string;
  onSearch: (search: string) => void;
  children: ReactNode;
};

const JiraSearchField: FC<JiraSearchFieldProps> = ({ search, onSearch, children }) => {
  const board = useJiraBoard();
  const [draft, setDraft] = useState<{ search: string; value: string }>();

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
    >
      {children}
    </PageSearch>
  );
};

const showBacklogColumn = (backlog: Backlog, shown: boolean) => {
  flushSync(() => backlog.onShow(shown));

  if (shown) {
    document
      .querySelector('.jira-board > .board-column')
      ?.scrollIntoView({ block: 'nearest', inline: 'start' });
  }
};

const BACKLOG = 'backlog';

const BoardFilter: FC<{ view: JiraViewState }> = ({ view }) => {
  const { backlog, types, type } = view;

  return (
    <PageFilter
      label="Board filters"
      groups={[
        {
          key: 'types',
          title: 'Types',
          options: view.loading ? [] : worthChoosing(types, type),
          value: type,
        },
        {
          key: 'columns',
          title: 'Columns',
          options: backlog ? [{ id: BACKLOG, label: 'Backlog', count: backlog.count }] : [],
          value: backlog?.shown ? [BACKLOG] : [],
        },
      ]}
      onChange={({ types: chosen = [], columns = [] }) => {
        const shown = columns.includes(BACKLOG);

        view.setType(chosen);

        if (backlog && backlog.shown !== shown) showBacklogColumn(backlog, shown);
      }}
      onClear={() => {
        view.clearFilters();

        if (backlog?.shown) showBacklogColumn(backlog, false);
      }}
    />
  );
};

const JiraHeader: FC<{ view: JiraViewState }> = ({ view }) => (
  <PageBar
    title="Jira"
    titleId="jira-title"
    actions={
      <>
        {view.tab === 'search' ? (
          <JiraSearchField search={view.search} onSearch={view.setSearch}>
            <PageFilter
              label="Result filters"
              groups={[
                {
                  key: 'status',
                  title: 'Status',
                  options: worthChoosing(view.statuses, view.status),
                  value: view.status,
                },
              ]}
              onChange={({ status = [] }) => view.setStatus(status)}
            />
          </JiraSearchField>
        ) : (
          <PageSearch
            label="Filter the board"
            placeholder="Filter the board"
            value={view.filter}
            onChange={view.setFilter}
          >
            <BoardFilter view={view} />
          </PageSearch>
        )}
        <RefreshButton
          label="Refresh"
          fetching={view.query.isFetching}
          onRefresh={() => {
            void view.query.refetch();
          }}
        />
      </>
    }
  >
    <BoardPicker />
    <JiraTabs tab={view.tab} />
    {view.tab !== 'search' && <Assignees view={view} />}
  </PageBar>
);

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

const CHIP_WIDTH = 50;
const LETTER_WIDTH = 7;

const chipsWidth = (names: string[]) =>
  names.reduce((width, name) => width + CHIP_WIDTH + name.length * LETTER_WIDTH, 0);

const AssigneeChips: FC<{ view: JiraViewState }> = ({ view }) => {
  const { assignees, people, setAssignees } = view;

  return people.map(({ id, person }) => (
    <ToggleButton
      key={id}
      className="filter-chip filter-chip-person"
      isSelected={assignees.includes(id)}
      onChange={(selected) =>
        setAssignees(selected ? [...assignees, id] : assignees.filter((item) => item !== id))
      }
      aria-label={person?.name ?? UNASSIGNED}
    >
      <PersonAvatar person={person} size={20} />
      <span className="filter-chip-name">{chipName(person)}</span>
    </ToggleButton>
  ));
};

const Assignees: FC<{ view: JiraViewState }> = ({ view }) => {
  const { assignees, people, setAssignees } = view;
  const [{ width }, place] = useElementSize();
  const reading = view.loading ? (view.shape ?? FIRST_BOARD) : undefined;
  const names = reading?.people ?? people.map(({ person }) => chipName(person));
  const folded = width > 0 && chipsWidth(names) > width;

  return (
    <div ref={place} className="jira-assignees" role="group" aria-label="Assignee">
      {folded && (
        <FilterMenu
          label="Assignee"
          options={people.map(({ id, person }) => ({ id, label: person?.name ?? UNASSIGNED }))}
          value={assignees}
          onChange={setAssignees}
        />
      )}
      {!folded && reading && <AssigneeBones names={names} />}
      {!folded && !reading && <AssigneeChips view={view} />}
    </div>
  );
};

type JiraBoardProps = {
  issues: JiraIssue[];
  shown: JiraIssue[];
  hidden?: string;
  linked: (issue: JiraIssue) => boolean;
  move: ReturnType<typeof useStatusMoves>;
};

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
  const client = useQueryClient();
  const board = useJiraBoard();
  const dragged = useDragged(issues);

  const inColumn = (column: JiraBoardColumn) => (issue: JiraIssue) =>
    column.lanes.some((lane) => onLane(board, lane, issue));

  const columns = columnsOf(board, hidden);

  return (
    <BoardColumns>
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
              pending={move.pending.length > 0}
              zones={dragged.zonesOf(column)}
              onDrag={dragged.onDrag}
              onMove={(key, status) => {
                const issue = issues.find((item) => item.key === key);

                if (!issue || issue.status === status) return;

                const transitions = client.getQueryData(
                  transitionsOptions(key, issue.status).queryKey,
                );

                move.push(
                  statusChange(
                    issue,
                    status,
                    transitions?.find((item) => item.status === status),
                  ),
                );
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
};

const SearchResults: FC<SearchResultsProps> = ({ search, issues, linked, status }) => {
  const board = useJiraBoard();
  const found = issues ?? [];
  const wanted = new Set(status.filter((id) => found.some((issue) => issue.status === id)));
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
