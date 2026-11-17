import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { type Todo } from '@visor/shared/todo-list';
import { todoConversationKeys } from '@visor/shared/todo-start';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, lazy, Suspense, useState } from 'react';

import { useConversationsWith } from '@/web/archive/archive';
import { useDashboard } from '@/web/data/dashboard';
import { typedTicketKey } from '@/web/link-picker/typed-ticket';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { SectionToggle } from '@/web/shared/SectionToggle';

import { doneTodosOptions, useTodoLookup } from './data';
import { useMoveTodo } from './hooks';
import { QuickCapture } from './QuickCapture';
import { dayLabel } from './todo-dates';
import { groupTodos } from './todo-groups';
import { useTicketProjects, useTodoStates } from './todo-state';
import { CompletionStatus } from './TodoCompletion';
import { TodoRows, type TodoRowsContext } from './TodoRows';
import { rememberOutline } from './todos-outline';
import { TodosSkeleton } from './TodosSkeleton';
import './assets/todos.css';

// The details load when a to-do first opens, with its editor, links and Start choices, as the
// calendar loads them.
const TodoEditor = lazy(() =>
  import('./TodoEditor').then((module) => ({ default: module.TodoEditor })),
);

// The completed ones the dashboard carries, from the last week, and older ones read a page at a
// time while the section is open, each once, the latest completed first.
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
      if (result.isFetchNextPageError)
        toast.error("Couldn't show more completed to-dos", {
          error: result.error,
          retry: showMore,
        });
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

const useTodosPage = () => {
  const dashboard = useDashboard().data;
  const search = useSearch({ from: '/_workspace/todos' });
  const navigate = useNavigate({ from: '/todos' });
  const [, selectConversation] = useSelectedTicket();
  const moves = useMoveTodo();
  const [status, setStatus] = useState('');
  const todos = dashboard?.todos ?? [];
  const groups = groupTodos(todos);
  const completed = useCompleted(groups.completed, dashboard?.doneTodos ?? 0);

  // A to-do opened by its address that the dashboard doesn't carry, like one done long ago.
  const named = useTodoLookup(dashboard?.todos, search.todo ? [search.todo] : []).items;

  // Linked chats the dashboard doesn't list, as archived ones, are read by their keys.
  const conversations = useConversationsWith(
    dashboard,
    [...todos, ...completed.todos].flatMap((todo) => [
      ...(todo.conversationKeys ?? []),
      ...todoConversationKeys(todo),
    ]),
  ).filter((item, index, all) => all.findIndex((other) => other.key === item.key) === index);

  const states = useTodoStates([...todos, ...completed.todos]);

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
    onStatus: setStatus,
  };

  return {
    loaded: dashboard !== undefined,
    groups,
    completed,
    empty: todos.length === 0 && completed.total === 0,
    editing: [...todos, ...completed.todos, ...named].find((todo) => todo.id === search.todo),
    status,
    rows,
    show,
    selectConversation,
  };
};

type TodoGroupsProps = { page: ReturnType<typeof useTodosPage> };

const OpenGroups: FC<TodoGroupsProps> = ({ page: { groups, rows } }) => (
  <>
    <section className="todo-group" aria-labelledby="todos-today" data-group="today">
      <h2 id="todos-today">Today</h2>
      {groups.today.length > 0 ? (
        <TodoRows label="Today" todos={groups.today} sortable {...rows} />
      ) : (
        <p className="todo-group-empty">Nothing due today.</p>
      )}
    </section>
    {groups.upcoming.length > 0 && (
      <section className="todo-group" aria-labelledby="todos-upcoming" data-group="upcoming">
        <h2 id="todos-upcoming">Upcoming</h2>
        {groups.upcoming.map(({ date, todos }) => (
          <div key={date} className="todo-day">
            <h3>{dayLabel(date)}</h3>
            <TodoRows label={dayLabel(date)} todos={todos} sortable {...rows} />
          </div>
        ))}
      </section>
    )}
    {groups.someday.length > 0 && (
      <section className="todo-group" aria-labelledby="todos-someday" data-group="someday">
        <h2 id="todos-someday">Someday</h2>
        <TodoRows label="Someday" todos={groups.someday} sortable {...rows} />
      </section>
    )}
  </>
);

const CompletedGroup: FC<TodoGroupsProps> = ({ page: { completed, rows } }) => {
  if (completed.total === 0) return null;

  return (
    <section className="todo-group todo-completed" aria-label="Completed">
      <SectionToggle
        label="Completed"
        count={completed.total}
        collapsed={!completed.open}
        controls="todos-completed"
        onToggle={completed.toggle}
      />
      <div id="todos-completed" hidden={!completed.open}>
        {completed.open && <TodoRows label="Completed" todos={completed.todos} {...rows} />}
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

export const TodosPage: FC = () => {
  const page = useTodosPage();
  const ticketProjects = useTicketProjects();

  return (
    <section className="todos-page" aria-label="To-dos">
      <header className="todos-heading">
        {/* The top bar already says To-dos, so the heading is only for screen readers. */}
        <h1 className="sr-only">To-dos</h1>
        <QuickCapture ticketIn={(title) => typedTicketKey(title, ticketProjects)} />
      </header>
      {page.loaded ? (
        <div className="todos-list" ref={rememberOutline} {...{ [VIM.pane]: 'todos' }}>
          <CompletionStatus message={page.status} />
          {page.empty ? (
            <p className="todos-empty">Nothing to do yet. Add a to-do above.</p>
          ) : (
            <>
              <OpenGroups page={page} />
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
