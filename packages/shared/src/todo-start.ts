import { MAX_MESSAGE_LENGTH } from './messages';
import type { Todo, TodoProgress } from './todo-list';
import { isActiveTicket, needsOwner, type Ticket } from './types';

// What Start runs and how a todo's work stands, which only the screens that start todos and the
// server read. Apart from the todo itself, so pages that only show todos don't load them.

/** What Start runs: a ticket's run, staged work in a project, or a chat. */
export type TodoStartKind = 'ticket' | 'project' | 'chat';

/**
 * What Start runs for a todo. A local task it already made is started rather than made again;
 * otherwise a chat when one was chosen, then its ticket, then staged work in its project or on the
 * workflow chosen, and else a chat.
 */
export const todoStartKind = (
  todo: Pick<Todo, 'workflow' | 'ticket' | 'project' | 'start'>,
): TodoStartKind => {
  if (todo.workflow) return 'project';

  if (todo.start?.chat) return 'chat';

  if (todo.ticket) return 'ticket';

  return todo.project || todo.start?.workflow ? 'project' : 'chat';
};

// What the text says, whatever its spacing: every run of spaces, tabs and line breaks reads as one.
const words = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Whether a todo's title and notes say the same as another's, as the owner would read them. */
export const sameWords = (a: Pick<Todo, 'title' | 'notes'>, b: Pick<Todo, 'title' | 'notes'>) =>
  words(a.title) === words(b.title) && words(a.notes) === words(b.notes);

/** The first message of the chat Start makes from a todo: its title, then its notes. */
export const todoMessage = (todo: Pick<Todo, 'title' | 'notes'>) =>
  [todo.title, todo.notes.trim()].filter(Boolean).join('\n\n');

/** The linked instance a todo's local task is on, when it isn't this one. */
export const todoWorkOn = (todo: Pick<Todo, 'workflow' | 'workflowOn'>) =>
  todo.workflow ? todo.workflowOn : undefined;

/**
 * Why Start would be refused, from the todo and the project folders of the instance it runs on,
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

  if (todoWorkOn(todo))
    return "This todo's staged work is on another linked instance. Start it there.";

  const kind = todoStartKind(todo);

  if (projects && kind !== 'ticket' && todo.project && !projects.includes(todo.project))
    return "This todo's project isn't a project here. Choose another project.";

  if (kind === 'chat' && todoMessage(todo).length > MAX_MESSAGE_LENGTH)
    return `A chat's first message holds up to ${MAX_MESSAGE_LENGTH} characters. Shorten the notes.`;

  return undefined;
};

/** A conversation as the dashboard or the server reads it, enough to tell where it stands. */
export type TodoConversation = Pick<Ticket, 'key'> &
  Parameters<typeof needsOwner>[0] &
  Partial<Pick<Ticket, 'archivedAt'>>;

/** The conversations a todo's work is in here: the runs Start made, and its local task's run. */
export const todoConversationKeys = (todo: Pick<Todo, 'started' | 'workflow'>) => [
  ...new Set([
    ...(todo.started ?? []).map(({ key }) => key),
    ...(todo.workflow ? [todo.workflow] : []),
  ]),
];

/**
 * Where a todo's agent work stands on this instance, from its conversations: it needs you
 * while one Start made, or the run in `also`, waits on the owner, is in progress while one still
 * works, and is otherwise not started. Archived conversations and ones only linked by hand don't
 * count.
 */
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
