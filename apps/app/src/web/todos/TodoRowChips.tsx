import { Link } from '@tanstack/react-router';
import type { Cron } from '@visor/shared/crons';
import { type Todo, todoSeries } from '@visor/shared/todo-list';
import { hasAnswered, type Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { StatusIcon } from '@visor/ui/ui';
import { CalendarDays, Check, Clock, Columns3, Link2, Repeat2 } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { nextLabel } from '@/web/crons/next-run';

import { useTodoActions } from './hooks';
import { useRemoteBoard } from './remote-board';
import { RemoteBoardChip } from './RemoteBoard';
import { dueLabel, repeatLabel } from './todo-dates';

const DueChip: FC<{ todo: Todo }> = ({ todo }) => {
  const due = dueLabel(todo);

  if (!due) return null;

  return (
    <Link
      to="/calendar"
      search={{ date: due.calendarDay, view: 'agenda' }}
      className="todo-chip todo-due"
      data-tone={due.overdue ? 'warning' : undefined}
      title={`View in calendar: ${due.detail}`}
    >
      <CalendarDays size={14} aria-hidden="true" />
      <time dateTime={todo.dueAt}>
        {due.label}, {due.time}
      </time>
    </Link>
  );
};

/** Offers to check the to-do off once its chats have finished. It never completes on its own. */
const CheckOff: FC<{ todo: Todo }> = ({ todo }) => {
  const actions = useTodoActions(todo.id);

  return (
    <Button
      className="todo-chip"
      data-tone="accent"
      isDisabled={actions.pending}
      onPress={() =>
        actions.mutate(
          { action: 'complete', input: { revision: todo.revision } },
          { onError: (error) => toast.error(`Couldn't check off ${todo.title}`, { error }) },
        )
      }
    >
      <Check size={14} aria-hidden="true" />
      <span>Done? Check it off</span>
    </Button>
  );
};

type TodoRowChipsProps = {
  todo: Todo;
  conversations: Ticket[];
  crons: Cron[];
  onSelect: (key: string) => void;
};

type TodoChipProps = { icon: ReactNode; children: ReactNode; title?: string };

const TodoChip: FC<TodoChipProps> = ({ icon, children, title }) => (
  <span className="todo-chip" title={title}>
    {icon}
    <span>{children}</span>
  </span>
);

type ChatChipProps = { conversation: Ticket; onSelect: (key: string) => void };

const ChatChip: FC<ChatChipProps> = ({ conversation, onSelect }) => (
  <Button
    className="todo-chip"
    aria-label={`Open ${conversation.summary}`}
    onPress={() => onSelect(conversation.key)}
  >
    <StatusIcon
      status={conversation.status}
      pet={{ key: conversation.key, provider: conversation.provider }}
    />
    <span>{conversation.summary}</span>
  </Button>
);

export const TodoRowChips: FC<TodoRowChipsProps> = ({ todo, conversations, crons, onSelect }) => {
  const repeat = repeatLabel(todo.repeat);
  const keys = new Set(todo.conversationKeys);
  const linked = conversations.filter((item) => keys.has(item.key));
  const series = todoSeries(todo);

  // A repeating to-do's schedules show on the occurrence still open, not on those completed.
  const runs =
    todo.completedAt && todo.repeat
      ? []
      : crons.filter((cron) => cron.nextRunAt && cron.context?.todoIds?.includes(series));

  const finished = !todo.completedAt && linked.length > 0;
  const links = todo.urls?.length ?? 0;
  const board = useRemoteBoard(todo);

  return (
    <div className="todo-chips">
      <DueChip todo={todo} />
      {repeat && <TodoChip icon={<Repeat2 size={14} aria-hidden="true" />}>{repeat}</TodoChip>}
      {linked.map((conversation) => (
        <ChatChip key={conversation.key} conversation={conversation} onSelect={onSelect} />
      ))}
      {runs.map((cron) => (
        <TodoChip key={cron.id} title={cron.name} icon={<Clock size={14} aria-hidden="true" />}>
          {nextLabel(cron)}
        </TodoChip>
      ))}
      {links > 0 && (
        <TodoChip icon={<Link2 size={14} aria-hidden="true" />}>
          {links} {links === 1 ? 'link' : 'links'}
        </TodoChip>
      )}
      {board && <RemoteBoardChip board={board} />}
      {todo.workflow && !board && (
        <Link to="/board" className="todo-chip">
          <Columns3 size={14} aria-hidden="true" />
          <span>On the Board</span>
        </Link>
      )}
      {finished && linked.every(hasAnswered) && <CheckOff todo={todo} />}
    </div>
  );
};
