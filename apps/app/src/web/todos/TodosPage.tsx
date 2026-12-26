import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Project } from '@visor/shared/projects/projects';
import { projectName } from '@visor/shared/todos/start-words';
import { dayLabel } from '@visor/shared/todos/todo-dates';
import type { TodoFilters } from '@visor/shared/todos/todo-filters';
import { groupTodos } from '@visor/shared/todos/todo-groups';
import type { Todo } from '@visor/shared/todos/todo-list';
import { todoConversationKeys } from '@visor/shared/todos/todo-start';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { lazy, Suspense, useEffect, useId, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';
import { createStore, useStore } from 'zustand';

import { useArchivedLookup } from '~/web/archive/archive';
import { useDashboard, useDashboardPart } from '~/web/data/dashboard';
import { typedTicketKey } from '~/web/link-picker/typed-ticket';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { SectionToggle } from '~/web/shared/SectionToggle';

import { CaptureLinks } from './CaptureLinks';
import { doneTodosOptions, useTodoLookup } from './data';
import { useMoveTodo } from './hooks';
import { QuickCapture } from './QuickCapture';
import { watchReflow } from './reflow-hold';
import { animateMoves } from './row-motion';
import { admit, filterView, groupByProject, membership, membershipKey } from './todo-filters';
import { useStateAnswers, useTicketProjects, useTodoStates } from './todo-state';
import { CompletionStatus } from './TodoCompletion';
import { GroupBy, TodoFilterBar } from './TodoFilterBar';
import { TodoProjectIcon } from './TodoProject';
import { TodoRows } from './TodoRows';
import type { TodoRowsContext } from './TodoRows';
import { rememberOutline, useOutline } from './todos-outline';
import { TodosSkeleton } from './TodosSkeleton';
import { useTodoFilters } from './useTodoFilters';
import './assets/todos.css';

const TodoEditor = lazy(() =>
  import('./TodoEditor').then((module) => ({ default: module.TodoEditor })),
);

const useCompleted = (recent: readonly Todo[], total: number) => {
  const [open, setOpen] = useState(false);
  const older = useInfiniteQuery({ ...doneTodosOptions, enabled: open && total > recent.length });
  const read = older.data?.pages.flatMap((page) => page.items) ?? [];
  const listed = new Set(recent.map((todo) => todo.id));

  const todos = [...recent, ...read.filter((todo) => !listed.has(todo.id))].toSorted(
    (a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '') || a.id.localeCompare(b.id),
  );

  const showMore = () => {
    void older.fetchNextPage().then((result) => {
      if (result.isFetchNextPageError) {
        toast.error("Couldn't show more completed todos", {
          error: result.error,
          retry: showMore,
        });
      }
    });
  };

  return {
    todos,
    total,
    open,
    toggle: () => setOpen(!open),
    more: older.hasNextPage ? showMore : undefined,
    loadingMore: older.isFetchingNextPage,
  };
};

type States = TodoRowsContext['states'];

const useMembership = (
  open: readonly Todo[],
  states: States,
  filters: TodoFilters,
  key: string,
) => {
  const [members, setMembers] = useState(() => membership(key, open, states, filters));

  const next =
    members.key === key
      ? admit(members, open, states, filters)
      : membership(key, open, states, filters);

  if (next !== members) setMembers(next);

  return next;
};

const useFilteredList = (
  todos: readonly Todo[],
  done: readonly Todo[],
  states: States,
  projects: readonly Project[],
) => {
  const controls = useTodoFilters();
  const answers = useStateAnswers();
  const nameOf = (path: string) => projectName(path, projects);
  const open = todos.filter((todo) => !todo.completedAt);
  const { filters } = controls;

  const view = filterView({
    open,
    completed: done,
    states,
    filters,
    members: useMembership(
      open,
      states,
      filters,
      membershipKey(filters, answers, controls.byProject),
    ),
    answers,
    byProject: controls.byProject,
    nameOf,
  });

  return {
    controls,
    view,
    retryStates: answers.retry,
    byProject: controls.byProject,
    groups: groupTodos(view.shown),
    projectGroups: groupByProject(view.shown, states, nameOf),
    projectOf: (path?: string) => projects.find((project) => project.path === path),
  };
};

const pageStatus = createStore<{ message: string }>()(() => ({ message: '' }));
const setPageStatus = (message: string) => pageStatus.setState({ message });

const PageCompletionStatus: FC = () => {
  const message = useStore(pageStatus, (state) => state.message);

  useEffect(() => () => setPageStatus(''), []);

  return <CompletionStatus message={message} />;
};

const useLinkedConversations = (
  dashboard: Dashboard | undefined,
  todos: readonly Todo[],
  states: States,
) => {
  const linked = todos.flatMap((todo) => [
    ...(todo.conversationKeys ?? []),
    ...todoConversationKeys(todo),
  ]);

  const shown = new Set(linked);

  for (const { work } of states.values()) {
    if (work && 'key' in work && work.key) shown.add(work.key);
  }

  const listed = useDashboardPart((current) =>
    conversationsOf(current).filter((item) => shown.has(item.key)),
  ).data;

  const archived = useArchivedLookup(dashboard, linked);

  return [...(listed ?? []), ...archived].filter(
    (item, index, all) => all.findIndex((other) => other.key === item.key) === index,
  );
};

const useTodosPage = () => {
  const dashboard = useDashboard().data;
  const search = useSearch({ from: '/_workspace/todos' });
  const navigate = useNavigate({ from: '/todos' });
  const [, selectConversation] = useSelectedTicket();
  const moves = useMoveTodo();
  const todos = dashboard?.todos ?? [];
  const completed = useCompleted(groupTodos(todos).completed, dashboard?.doneTodos ?? 0);

  const named = useTodoLookup(dashboard?.todos, search.todo ? [search.todo] : []).items;

  const states = useTodoStates([...todos, ...completed.todos]);

  const conversations = useLinkedConversations(dashboard, [...todos, ...completed.todos], states);

  const list = useFilteredList(todos, completed.todos, states, dashboard?.projects ?? []);

  const show = (todo?: string) => {
    void navigate({ search: (previous) => ({ ...previous, todo }) });
  };

  const rows: TodoRowsContext = {
    order: todos.map((todo) => todo.id),
    conversations,
    states,
    crons: dashboard?.crons ?? [],
    moving: moves.pending,
    onMove: moves.move,
    onOpen: show,
    onSelect: selectConversation,
    onStatus: setPageStatus,
    open: search.todo,
  };

  return {
    loaded: dashboard !== undefined,
    ...list,
    completed,
    empty: todos.length === 0 && completed.total === 0,
    editing: [...todos, ...completed.todos, ...named].find((todo) => todo.id === search.todo),
    rows,
    show,
    selectConversation,
  };
};

type TodoGroupsProps = { page: ReturnType<typeof useTodosPage> };

type GroupHeadingProps = { id: string; name: string; count: number; icon?: ReactNode };

const GroupHeading: FC<GroupHeadingProps> = ({ id, name, count, icon }) => (
  <h2 id={id} className="todo-group-heading">
    {icon}
    <span className="todo-group-name">{name}</span>
    <span className="todo-group-count" aria-hidden="true">
      {count}
    </span>
  </h2>
);

const OpenGroups: FC<TodoGroupsProps> = ({ page: { groups, rows, view } }) => {
  const today = useId();
  const upcoming = useId();
  const someday = useId();

  return (
    <>
      {(groups.today.length > 0 || !view.filtered) && (
        <section className="todo-group" aria-labelledby={today} data-group="today">
          <GroupHeading id={today} name="Today" count={groups.today.length} />
          {groups.today.length > 0 ? (
            <div className="card todo-card">
              <TodoRows label="Today" todos={groups.today} sortable {...rows} />
            </div>
          ) : (
            <p className="todo-group-empty">Nothing due today.</p>
          )}
        </section>
      )}
      {groups.upcoming.length > 0 && (
        <section className="todo-group" aria-labelledby={upcoming} data-group="upcoming">
          <GroupHeading
            id={upcoming}
            name="Upcoming"
            count={groups.upcoming.reduce((sum, day) => sum + day.todos.length, 0)}
          />
          <div className="card todo-card">
            {groups.upcoming.map(({ date, todos }) => (
              <div key={date} className="todo-day">
                <h3>{dayLabel(date)}</h3>
                <TodoRows label={dayLabel(date)} todos={todos} sortable {...rows} />
              </div>
            ))}
          </div>
        </section>
      )}
      {groups.someday.length > 0 && (
        <section className="todo-group" aria-labelledby={someday} data-group="someday">
          <GroupHeading id={someday} name="Someday" count={groups.someday.length} />
          <div className="card todo-card">
            <TodoRows label="Someday" todos={groups.someday} sortable {...rows} />
          </div>
        </section>
      )}
    </>
  );
};

const ProjectGroups: FC<TodoGroupsProps> = ({ page: { projectGroups, projectOf, rows } }) => {
  const id = useId();

  return projectGroups.map(({ project, name, todos }, index) => (
    <section
      key={project ?? ''}
      className="todo-group"
      aria-labelledby={`${id}-${index}`}
      data-group="project"
    >
      <GroupHeading
        id={`${id}-${index}`}
        name={name}
        count={todos.length}
        icon={<TodoProjectIcon project={projectOf(project)} size={16} />}
      />
      <div className="card todo-card">
        <TodoRows label={name} todos={todos} sortable {...rows} />
      </div>
    </section>
  ));
};

const plural = (count: number) => `${count} open ${count === 1 ? 'todo' : 'todos'}`;

const HiddenByFilters: FC<TodoGroupsProps> = ({ page: { view, controls } }) => {
  const clear = (
    <Button className="button button-quiet" onPress={controls.clear}>
      Clear
    </Button>
  );

  if (!view.shown.length) {
    return (
      <div className="filtered-empty todos-filtered-empty">
        <p>No open todos match these filters.</p>
        {clear}
      </div>
    );
  }

  return view.hidden > 0 ? (
    <div className="filtered-empty todos-hidden">
      <p>{plural(view.hidden)} hidden by filters.</p>
      {clear}
    </div>
  ) : null;
};

const StatesFailed: FC<{ onRetry: () => void }> = ({ onRetry }) => (
  <div className="filtered-empty todos-states-failed" role="alert">
    <p>Couldn't read where your todos' work stands.</p>
    <Button className="button button-quiet" onPress={onRetry}>
      Try again
    </Button>
  </div>
);

const OpenList: FC<TodoGroupsProps> = ({ page }) => {
  const { view } = page;

  if (view.waiting) return null;

  // Without where the work stands, a state filter matches nothing, which is no reason to clear it.
  const unknown = view.failed && Boolean(page.controls.filters.state);

  // The failure says so under the rows, so its going away when an answer comes moves none of them.
  return (
    <>
      {(view.shown.length > 0 || !view.filtered) &&
        (page.byProject ? <ProjectGroups page={page} /> : <OpenGroups page={page} />)}
      {view.filtered && !unknown && <HiddenByFilters page={page} />}
      {view.failed && <StatesFailed onRetry={page.retryStates} />}
    </>
  );
};

// The search and the project or General pick narrow the completed rows read, and then the count,
// which counts unread ones too, goes; the state filter leaves them, since only open ones have one.
const CompletedGroup: FC<TodoGroupsProps> = ({ page: { completed, rows, view } }) => {
  const list = useId();

  if (completed.total === 0) return null;

  return (
    <section className="todo-group todo-completed" aria-label="Completed">
      <SectionToggle
        label="Completed"
        count={view.narrowsCompleted ? undefined : completed.total}
        collapsed={!completed.open}
        controls={list}
        onToggle={completed.toggle}
      />
      <div id={list} hidden={!completed.open}>
        {completed.open && view.completed.length > 0 && (
          <div className="card todo-card">
            <TodoRows label="Completed" todos={view.completed} {...rows} />
          </div>
        )}
        {completed.open && completed.more && (
          <Button
            className="button button-quiet todos-more"
            isDisabled={completed.loadingMore}
            onPress={completed.more}
          >
            Show more
          </Button>
        )}
      </div>
    </section>
  );
};

const TodosHeading: FC<TodoGroupsProps> = ({ page }) => {
  const ticketProjects = useTicketProjects();
  const wasEmpty = useOutline().includes('empty');

  return (
    <header className="todos-heading">
      <h1>Todos</h1>
      <span className="todos-open-count">{page.loaded && `${page.view.counts.open} open`}</span>
      <div className="todos-capture" {...{ [VIM.pane]: true }}>
        <QuickCapture
          Links={CaptureLinks}
          ticketIn={(title) => typedTicketKey(title, ticketProjects)}
        />
      </div>
      <GroupBy controls={page.controls} />
      {!(page.loaded ? page.empty : wasEmpty) && (
        <TodoFilterBar
          controls={page.controls}
          counts={page.loaded ? page.view.counts : undefined}
        />
      )}
    </header>
  );
};

const watchPage = (page: HTMLElement | null) => {
  const stopReflow = watchReflow(page);
  const stopMoves = animateMoves(page);

  return () => {
    stopReflow?.();
    stopMoves?.();
  };
};

export const TodosPage: FC = () => {
  const page = useTodosPage();

  return (
    <section className="todos-page" aria-label="Todos" ref={watchPage}>
      <TodosHeading page={page} />
      {page.loaded ? (
        <div
          className="todos-list"
          // The skeleton draws the plain view, so only that is remembered.
          ref={page.view.filtered || page.byProject ? undefined : rememberOutline}
          {...{ [VIM.pane]: 'todos' }}
        >
          <PageCompletionStatus />
          {page.empty ? (
            <p className="todos-empty">Nothing to do yet. Add a todo above.</p>
          ) : (
            <>
              <OpenList page={page} />
              <CompletedGroup page={page} />
            </>
          )}
        </div>
      ) : (
        <TodosSkeleton />
      )}
      {page.editing && (
        <Suspense fallback={null}>
          <TodoEditor
            key={page.editing.id}
            todo={page.editing}
            onClose={() => page.show(undefined)}
            onSelect={page.selectConversation}
          />
        </Suspense>
      )}
    </section>
  );
};
