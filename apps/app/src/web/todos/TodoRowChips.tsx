import { Link } from '@tanstack/react-router';
import type { Cron } from '@visor/shared/crons';
import { type Todo, todoSeries } from '@visor/shared/todo-list';
import { hasAnswered, type Project, type Ticket } from '@visor/shared/types';
import { JiraIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { StatusIcon } from '@visor/ui/ui';
import { CalendarDays, Check, Clock, Columns3, Link2, Repeat2 } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { nextLabel } from '~/web/crons/next-run';
import { useDashboardPart } from '~/web/data/dashboard';

import { useTodoActions } from './hooks';
import { projectTint } from './project-look';
import { useRemoteBoard } from './remote-board';
import { RemoteBoardChip } from './RemoteBoard';
import { dueLabel, repeatLabel } from './todo-dates';
import { projectName } from './todo-start';
import type { TodoState } from './todo-state';
import { useTodoTip } from './todo-tip';
import { TodoProjectIcon } from './TodoProject';
import { TodoTip } from './TodoTip';

/** When a todo is due, opening that day in the calendar. */
export const DueChip: FC<{ todo: Todo }> = ({ todo }) => {
  const due = dueLabel(todo);
  const { attach, node, props, shown } = useTodoTip();

  if (!due) return null;

  return (
    <>
      <Link
        ref={attach}
        to="/calendar"
        search={{ date: due.calendarDay, view: 'agenda' }}
        className="todo-chip todo-due"
        data-tone={due.overdue ? 'warning' : undefined}
        aria-description={`View in calendar: ${due.detail}`}
        {...props}
      >
        <CalendarDays size={14} aria-hidden="true" />
        <time dateTime={todo.dueAt}>
          {due.label}, {due.time}
        </time>
      </Link>
      <TodoTip anchor={node} open={shown}>
        View in calendar: {due.detail}
      </TodoTip>
    </>
  );
};

/** Offers to check the todo off once its chats have finished. It never completes on its own. */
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
  state?: TodoState;
  conversations: Ticket[];
  crons: Cron[];
  onSelect: (key: string) => void;
};

type TodoChipProps = { icon: ReactNode; children: ReactNode; tip?: string };

const TodoChip: FC<TodoChipProps> = ({ icon, children, tip }) => {
  const { attach, node, props, shown } = useTodoTip();

  return (
    <>
      <span ref={attach} className="todo-chip" {...props}>
        {icon}
        <span>{children}</span>
      </span>
      {tip && (
        <TodoTip anchor={node} open={shown}>
          {tip}
        </TodoTip>
      )}
    </>
  );
};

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

type ProjectChipProps = { path: string; projects: readonly Project[] };

// The project in its own icon and colour, tinted as a coloured project's chats are.
const ProjectChip: FC<ProjectChipProps> = ({ path, projects }) => {
  const project = projects.find((item) => item.path === path);

  return (
    <span className="todo-chip todo-project" {...projectTint(project)}>
      <TodoProjectIcon project={project} />
      <span>{projectName(path, projects)}</span>
    </span>
  );
};

/** What Start runs from: the ticket, opening it, and the project. */
const StartLinks: FC<{ todo: Todo }> = ({ todo }) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];

  return (
    <>
      {todo.ticket && (
        <Link to="/jira/$key" params={{ key: todo.ticket }} className="todo-chip todo-ticket">
          <JiraIcon size={13} />
          <span>{todo.ticket}</span>
        </Link>
      )}
      {todo.project && <ProjectChip path={todo.project} projects={projects} />}
    </>
  );
};

/** A local task Start made before it ran, here or on another instance. */
const BoardChip: FC<{ todo: Todo }> = ({ todo }) => {
  const board = useRemoteBoard(todo);

  return board ? (
    <RemoteBoardChip board={board} />
  ) : (
    <span className="todo-chip">
      <Columns3 size={14} aria-hidden="true" />
      <span>Task ready</span>
    </span>
  );
};

export const TodoRowChips: FC<TodoRowChipsProps> = ({
  todo,
  state,
  conversations,
  crons,
  onSelect,
}) => {
  const repeat = repeatLabel(todo.repeat);
  const work = state?.work;
  const working = work && 'key' in work ? work.key : undefined;
  // The conversation Start made shows as its progress beside the row, not twice.
  const keys = new Set(todo.conversationKeys?.filter((key) => key !== working));
  const linked = conversations.filter((item) => keys.has(item.key));
  const series = todoSeries(todo);

  // A repeating todo's schedules show on the occurrence still open, not on those completed.
  const runs =
    todo.completedAt && todo.repeat
      ? []
      : crons.filter((cron) => cron.nextRunAt && cron.context?.todoIds?.includes(series));

  const finished = !todo.completedAt && !working && linked.length > 0;
  const links = todo.urls?.length ?? 0;

  return (
    <div className="todo-chips">
      <StartLinks todo={todo} />
      {repeat && <TodoChip icon={<Repeat2 size={14} aria-hidden="true" />}>{repeat}</TodoChip>}
      {linked.map((conversation) => (
        <ChatChip key={conversation.key} conversation={conversation} onSelect={onSelect} />
      ))}
      {runs.map((cron) => (
        <TodoChip key={cron.id} tip={cron.name} icon={<Clock size={14} aria-hidden="true" />}>
          {nextLabel(cron)}
        </TodoChip>
      ))}
      {links > 0 && (
        <TodoChip icon={<Link2 size={14} aria-hidden="true" />}>
          {links} {links === 1 ? 'link' : 'links'}
        </TodoChip>
      )}
      {todo.workflow && !todo.started?.length && <BoardChip todo={todo} />}
      {finished && linked.every(hasAnswered) && <CheckOff todo={todo} />}
    </div>
  );
};
