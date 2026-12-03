import { MAX_MESSAGE_LENGTH } from '../chats/messages';
import { isActiveTicket, needsOwner } from '../types';
import type { Ticket } from '../types';
import type { Todo, TodoProgress } from './todo-list';

// What Start runs and how a todo's work stands, which only the screens that start todos and the
// server read. Apart from the todo itself, so pages that only show todos don't load them.

export type TodoStartKind = 'ticket' | 'project' | 'chat';

export const todoStartKind = (
  todo: Pick<Todo, 'workflow' | 'ticket' | 'project' | 'start'>,
): TodoStartKind => {
  if (todo.workflow) return 'project';

  if (todo.start?.chat) return 'chat';

  if (todo.ticket) return 'ticket';

  return todo.project || todo.start?.workflow ? 'project' : 'chat';
};

const words = (text: string) => text.replaceAll(/\s+/g, ' ').trim();

export const sameWords = (a: Pick<Todo, 'title' | 'notes'>, b: Pick<Todo, 'title' | 'notes'>) =>
  words(a.title) === words(b.title) && words(a.notes) === words(b.notes);

export const todoMessage = (todo: Pick<Todo, 'title' | 'notes'>) =>
  [todo.title, todo.notes.trim()].filter(Boolean).join('\n\n');

export const todoWorkOn = (todo: Pick<Todo, 'workflow' | 'workflowOn'>) =>
  todo.workflow ? todo.workflowOn : undefined;

// oxlint-disable-next-line visor/comments
/**
 * Why Start would be refused, from the todo and the project directories of the instance it runs on,
 * or undefined. Without them, as for another instance's, the project waits for that instance to
 * say. Jira's rule, the model and the workflow need the instance itself, so only it applies them.
 */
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
