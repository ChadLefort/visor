import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { arr, obj, str } from '@earendil-works/pi-schema';
import { RequestError } from '@visor/shared/responses';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { textOutput } from '~/server/tools/text-output';

import { readOwner, TodosDoc } from './documents';
import type { StoredItem } from './documents';

const CHECKLIST_LIMIT = 50;

type Checklist = { items: ConversationTodo[]; ownerTodos?: number };

const ownerTodoNumber = (todos: Checklist) =>
  Math.max(
    todos.ownerTodos ?? 0,
    ...todos.items.map((item) => Number(/^owner-(\d+)$/.exec(item.id)?.[1] ?? 0)),
  );

export const addOwnerTodo = (todos: Checklist, subject: string) => {
  if (todos.items.length >= CHECKLIST_LIMIT) {
    throw new RequestError('invalid-request', 'The todo list is full.');
  }

  const next = ownerTodoNumber(todos) + 1;

  todos.ownerTodos = next;
  todos.items.push({ id: `owner-${next}`, subject, status: 'pending' });
};

const replaceChecklist = (todos: Checklist, items: ConversationTodo[]) => {
  const kept = todos.items.filter(
    (item) => item.id.startsWith('owner-') && !items.some((next) => next.id === item.id),
  );

  if (items.length + kept.length > CHECKLIST_LIMIT) {
    throw new Error(
      `The checklist holds ${CHECKLIST_LIMIT} items and the owner has ${kept.length}. Send at most ${CHECKLIST_LIMIT - kept.length} of yours.`,
    );
  }

  todos.items = [...items, ...kept];

  return kept
    .filter((item) => item.status !== 'completed')
    .map(({ id, subject }) => ({ id, subject }));
};

export const openTodosReminder = async (
  tx: Tx,
  conversationId: ConversationId,
  item: StoredItem,
) => {
  const todos = await tx.doc(TodosDoc, conversationId);
  const open = todos.items.filter((todo) => todo.status !== 'completed');
  const round = `${item.stage}:${item.results.length}`;

  if (!open.length || todos.reminded === round) return undefined;

  todos.reminded = round;

  return `Not recorded yet. Your checklist still shows ${open.map((todo) => `"${todo.subject}"`).join(', ')} as not done. Update it with \`checklist\`: mark what you finished completed and leave later work pending, then finish the stage again.`;
};

export const checklistTool = defineTool({
  ...toolRegistration('checklist'),
  description:
    "Replace your short progress checklist for this conversation. Keep one when the owner wants to follow along, and for longer work in several parts: write it before you start, and update it as you finish each part. Keep stable IDs when updating. The owner sees a main conversation's checklist next to it; a subagent's stays its own. Items with owner- IDs are the owner's: they stay even when you leave them out, and you mark them completed when done.",
  parameters: obj({
    items: arr(
      obj({
        id: str({ pattern: '^[\\w-]{1,40}$' }),
        subject: str({ minLength: 1, maxLength: 240 }),
        status: StringEnum(['pending', 'in_progress', 'completed'] as const),
      }),
      { maxItems: CHECKLIST_LIMIT },
    ),
  }),
  replay: 'safe',
  execute: async (args, api, context) => {
    const subagent = (await readOwner(api, api.conversationId, context)) !== api.conversationId;

    const kept = await api.commit(async (tx) => {
      return replaceChecklist(await tx.doc(TodosDoc, api.conversationId), args.items);
    }, context);

    if (subagent) {
      return textOutput(
        `Saved ${args.items.length} items to your own checklist. Your primary reads your answer, not this list, so say there what is done and what isn't.`,
      );
    }

    const note = kept.length
      ? `\nThe owner's items still open: ${kept.map((item) => `${item.id} ${item.subject}`).join('; ')}`
      : '';

    return textOutput(`Saved ${args.items.length} items.${note}`);
  },
});

export const clearCompletedTodos = (todos: Checklist) => {
  const open = todos.items.filter((item) => item.status !== 'completed');

  todos.ownerTodos = ownerTodoNumber(todos);

  const cleared = todos.items.length - open.length;

  todos.items = open;

  return cleared;
};
