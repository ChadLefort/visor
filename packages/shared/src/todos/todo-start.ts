import { ticketPlace } from '../chats/chats';
import type { NewChatPlace } from '../chats/chats';
import { MAX_MESSAGE_LENGTH } from '../chats/messages';
import { isActiveTicket, needsOwner } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import type { Todo, TodoProgress, TodoWork } from './todo-list';

export const TODO_PROGRESS_POLL = { staleTime: 1000, refetchInterval: 15_000 };

export type TodoStartKind = 'ticket' | 'project' | 'chat';

export const todoStartKind = (
  todo: Pick<Todo, 'workflow' | 'ticket' | 'project' | 'start'>,
): TodoStartKind => {
  if (todo.workflow) return 'project';

  if (todo.start?.chat) return 'chat';

  if (todo.ticket) return 'ticket';

  return todo.project || todo.start?.workflow ? 'project' : 'chat';
};

export const startsElsewhere = (
  { workflow, start }: Pick<Todo, 'workflow' | 'start'>,
  self: string | undefined,
) => (workflow || start?.instance === self ? undefined : start?.instance);

export const todoPlace = (
  todo: Parameters<typeof todoStartKind>[0],
  self: string | undefined,
): NewChatPlace => {
  const kind = todoStartKind(todo);

  if (startsElsewhere(todo, self)) return { mode: 'folder' };

  if (kind === 'ticket' && todo.ticket) return ticketPlace(todo.ticket);

  return {
    mode: kind === 'project' ? 'worktree' : 'folder',
    ...(todo.project ? { folder: todo.project } : {}),
  };
};

const words = (text: string) => text.replaceAll(/\s+/g, ' ').trim();

export const sameWords = (a: Pick<Todo, 'title' | 'notes'>, b: Pick<Todo, 'title' | 'notes'>) =>
  words(a.title) === words(b.title) && words(a.notes) === words(b.notes);

export const todoMessage = (todo: Pick<Todo, 'title' | 'notes'>) =>
  [todo.title, todo.notes.trim()].filter(Boolean).join('\n\n');

export const todoWorkOn = (todo: Pick<Todo, 'workflow' | 'workflowOn'>) =>
  todo.workflow ? todo.workflowOn : undefined;

export const todoStartRefusal = (
  todo: Pick<
    Todo,
    'title' | 'notes' | 'completedAt' | 'workflow' | 'workflowOn' | 'ticket' | 'project' | 'start'
  >,
  projects?: readonly string[],
) => {
  if (todo.completedAt) return 'Reopen this todo before starting it.';

  if (todoWorkOn(todo)) {
    return "This todo's staged work is on another linked instance. Start it there.";
  }

  const kind = todoStartKind(todo);

  if (projects && kind !== 'ticket' && todo.project && !projects.includes(todo.project)) {
    return "This todo's project isn't a project here. Choose another project.";
  }

  if (kind === 'chat' && todoMessage(todo).length > MAX_MESSAGE_LENGTH) {
    return `A chat's first message holds up to ${MAX_MESSAGE_LENGTH} characters. Shorten the notes.`;
  }

  return undefined;
};

export type TodoConversation = Pick<Ticket, 'key'> &
  Parameters<typeof needsOwner>[0] &
  Partial<Pick<Ticket, 'archivedAt'>>;

export const todoConversationKeys = (todo: Pick<Todo, 'started' | 'workflow'>) => [
  ...new Set([
    ...(todo.started ?? []).map(({ key }) => key),
    ...(todo.workflow ? [todo.workflow] : []),
  ]),
];

export const todoProgress = (
  todo: Pick<Todo, 'started' | 'workflow'>,
  conversations: readonly TodoConversation[],
  also: readonly string[] = [],
): TodoProgress => {
  const keys = new Set([...todoConversationKeys(todo), ...also]);

  const linked = conversations.filter((item) => keys.has(item.key) && !item.archivedAt);
  const waiting = linked.find(needsOwner);

  if (waiting) return { state: 'needs-you', key: waiting.key };

  const working = linked.find(isActiveTicket);

  return working ? { state: 'in-progress', key: working.key } : { state: 'not-started' };
};

export const mayWorkElsewhere = (todo: Pick<Todo, 'start' | 'asked'>) =>
  Boolean(todo.start?.instance || todo.asked?.length);

type WorkAnswers = {
  here?: Record<string, TodoWork>;
  there?: Record<string, TodoWork>;
};

export const todoWork = (
  todo: Pick<Todo, 'id' | 'start' | 'asked'>,
  { here, there }: WorkAnswers,
): TodoWork | undefined => {
  const work = here?.[todo.id];

  if (!work || !mayWorkElsewhere(todo)) return work;

  return there ? (there[todo.id] ?? work) : undefined;
};

export const finishedWork = (todo: Pick<Todo, 'start'>, work: TodoWork | undefined) =>
  work?.state === 'finished' && work.on === todo.start?.instance ? work.key : undefined;
