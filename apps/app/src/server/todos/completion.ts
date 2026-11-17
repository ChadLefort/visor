import { createHash } from 'node:crypto';

import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { nextRun } from '@visor/shared/cron-schedule';
import { WorkflowControlError } from '@visor/shared/responses';

import { TombstonesDoc } from '@/server/planning/tombstones';

import { bumpRevision, type StoredTodo } from './documents';

// The repeat's date after the completed occurrence's, from that occurrence alone, so every linked
// instance that completes it makes the same next one however late. One completed overdue brings
// the next date it missed rather than skipping ahead to today.
const nextDueAt = (todo: StoredTodo) => {
  if (!todo.repeat) return undefined;

  if (!todo.dueAt || !todo.timeZone || todo.repeat.kind === 'once') {
    throw new WorkflowControlError('invalid-request', 'Repeat needs a due date and time zone.');
  }

  const anchor = new Date(todo.dueAt);
  const next = nextRun(todo.repeat, todo.timeZone, anchor, anchor);

  if (!next || !Number.isFinite(next.getTime())) {
    throw new WorkflowControlError('invalid-request', 'The next due date could not be calculated.');
  }

  return next.toISOString();
};

/**
 * The occurrence that follows the to-do `previous`, due at `dueAt`, named from those two alone.
 * Every linked instance that completes `previous` makes this same to-do, so sync sees only one,
 * and it's never `previous` itself or one before it, even when `previous` was moved.
 */
export const occurrenceId = (previous: string, dueAt: string) => {
  const hex = createHash('sha256').update(`${previous}\n${dueAt}`).digest('hex');
  // Shaped like the random version 4 IDs every to-do has.
  const variant = ((Number.parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16);

  return `todo-${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

type TodoList = { todos: Record<string, StoredTodo>; order: string[] };

type CompletionDocs = { tx: Tx; root: ConversationId; doc: TodoList };

// The next occurrence takes the to-do's place in the list, with its notes, repeat and links. The
// Board task and the work Start made stay with the occurrence that started them. It's stamped as made when the one before
// was, so the copy every instance makes is identical and older than any real edit or deletion of
// it: a completion made later elsewhere never undoes one, and one deleted here stays deleted.
const addNext = async ({ tx, root, doc }: CompletionDocs, todo: StoredTodo, dueAt: string) => {
  const series = todo.series ?? todo.id;
  const id = occurrenceId(todo.id, dueAt);
  const graves = (await tx.doc(TombstonesDoc, root)).todos;

  if (Object.hasOwn(doc.todos, id) || Object.hasOwn(graves, id)) return;

  const {
    workflow: _workflow,
    workflowOn: _workflowOn,
    started: _started,
    otherStarts: _otherStarts,
    completedAt: _completedAt,
    ...fields
  } = todo;

  doc.todos[id] = {
    ...fields,
    owner: { ...todo.owner },
    id,
    series,
    dueAt,
    revision: 0,
    createdAt: todo.createdAt,
    updatedAt: todo.createdAt,
  };

  const at = doc.order.indexOf(todo.id);

  doc.order.splice(at < 0 ? doc.order.length : at, 0, id);
};

/**
 * Completing a to-do marks it done. A repeating one also adds its next occurrence, due on the
 * repeat's date after this one's. Call inside the commit that checked the to-do's revision.
 */
export const changeCompletion = async (
  docs: CompletionDocs,
  todo: StoredTodo,
  completed: boolean,
  now = new Date(),
) => {
  if (!completed) {
    if (!todo.completedAt) return;

    delete todo.completedAt;
    bumpRevision(todo, now.toISOString());

    return;
  }

  if (todo.completedAt) return;

  const dueAt = nextDueAt(todo);

  todo.completedAt = now.toISOString();
  bumpRevision(todo, now.toISOString());

  if (dueAt) await addNext(docs, todo, dueAt);
};
