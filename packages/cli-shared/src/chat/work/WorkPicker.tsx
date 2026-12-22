import { matching } from '@visor/cli-shared/popup/matching';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import { statusLine } from '@visor/shared/needs-you/needs-you-words';
import { workWords } from '@visor/shared/todos/start-words';
import { dueLabel } from '@visor/shared/todos/todo-dates';
import { isGoing, TODO_ID } from '@visor/shared/todos/todo-list';
import type { Todo, TodoWork } from '@visor/shared/todos/todo-list';
import { useState } from 'react';

import { useDashboardPart, useTodos } from '../backend/live';
import { useLinked } from '../runs/useInstances';
import { useChat } from '../screen/store';
import { TicketView } from './TicketView';
import { TodoView } from './TodoView';
import { useMyTickets } from './useMyTickets';
import { useOpenWork } from './useStartTodo';
import { useTodo } from './useTodo';
import { useTodoWork } from './useTodoWork';

const PEEK = 'tab';

const NO_CONVERSATIONS: Ticket[] = [];

const useConversations = () =>
  useDashboardPart((dashboard) => conversationsOf(dashboard)) ?? NO_CONVERSATIONS;

type ViewItem = (id: string) => void;

const useTicketRow = (view: ViewItem) => {
  const openChat = useChat((state) => state.openChat);
  const conversations = useConversations();

  return (issue: JiraIssue): PickerItem => {
    const going = conversations.find(({ key }) => key === issue.key);
    const show = () => view(issue.key);

    return {
      id: issue.key,
      label: `${issue.key} ${issue.summary}`,
      detail: going ? statusLine(going) : issue.status,
      group: 'My tickets',
      mark: <span fg={providerColors.jira}>{icons.jira}</span>,
      key: going && PEEK,
      run: going ? () => openChat(going.key) : show,
    };
  };
};

const useTodoRow = (view: ViewItem) => {
  const hex = useHex();
  const openChat = useChat((state) => state.openChat);
  const openWork = useOpenWork();
  const { nameOf } = useLinked(true);
  const conversations = useConversations();

  const wordsOf = (todo: Todo, work: TodoWork | undefined) => {
    if (!isGoing(work)) return todo.completedAt ? 'Done' : dueLabel(todo)?.label;

    if (work.on) return `${workWords(work, undefined)} on ${nameOf(work.on)}`;

    return workWords(
      work,
      conversations.find(({ key }) => key === work.key),
    );
  };

  return (todo: Todo, work: TodoWork | undefined): PickerItem => {
    const going = isGoing(work) ? work : undefined;
    const show = () => view(todo.id);

    const openIt = () => {
      if (going?.on) void openWork(going.key, going.on);
      else if (going) openChat(going.key);
    };

    return {
      id: todo.id,
      label: todo.title,
      detail: wordsOf(todo, work),
      group: 'Todos',
      mark: todo.completedAt ? (
        <span fg={hex.success}>{icons.checkmark}</span>
      ) : (
        <span fg={hex.info}>{icons.circle}</span>
      ),
      also: todo.notes,
      key: going && PEEK,
      run: going ? openIt : show,
    };
  };
};

type WorkListProps = { last?: string; onView: ViewItem };

const WorkList = ({ last, onView }: WorkListProps) => {
  const hex = useHex();
  const edit = useChat((state) => state.edit);
  const todos = useTodos();
  const { tickets, note } = useMyTickets();
  const workOf = useTodoWork(todos);
  const ticketRow = useTicketRow(onView);
  const todoRow = useTodoRow(onView);
  const [query, setQuery] = useState('');
  const isSearching = query.trim() !== '';

  const listed = [
    ...tickets
      .map(({ issue, active }) => ({ row: ticketRow(issue), active }))
      .filter(({ row, active }) => isSearching || active || row.key === PEEK)
      .map(({ row }) => row),
    ...todos
      .filter(({ completedAt }) => isSearching || !completedAt)
      .map((todo) => todoRow(todo, workOf(todo))),
    {
      id: 'add',
      label: 'Add a todo...',
      group: 'Todos',
      mark: <span fg={hex.success}>{icons.plus}</span>,
      run: () => edit({ what: 'todo', back: { pane: 'composer', overlay: 'work' } }),
    },
  ];

  return (
    <Picker
      title="Work"
      about="Your tickets and todos"
      wide
      note={note}
      initial={last}
      empty="Nothing matches."
      typing={{ icon: icons.search, placeholder: 'Search', onText: setQuery }}
      onKey={(key, item) => {
        if (key !== PEEK || item?.key !== PEEK) return false;

        onView(item.id);

        return true;
      }}
      items={matching(listed, query)}
    />
  );
};

type OneTodoProps = { id: string; onLeave: () => void };

const OneTodo = ({ id, onLeave }: OneTodoProps) => {
  const { todo, empty } = useTodo(id);

  if (todo) return <TodoView todo={todo} onLeave={onLeave} />;

  return <Picker title="Todo" searchable={false} items={[]} empty={empty} onLeave={onLeave} />;
};

export const WorkPicker = () => {
  const open = useChat((state) => state.open);
  const target = useChat((state) => state.target);
  const [last, setLast] = useState(target);

  const view = (id: string) => {
    setLast(id);
    open('work', id);
  };

  const back = () => open('work');

  if (!target) return <WorkList last={last} onView={view} />;

  const View = TODO_ID.test(target) ? OneTodo : TicketView;

  return <View key={target} id={target} onLeave={back} />;
};
