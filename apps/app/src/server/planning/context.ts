import type { Context } from '@earendil-works/chord/context';
import { withAbortSignal } from '@earendil-works/chord/context';
import type { CronContext } from '@visor/shared/crons/crons';
import { WorkflowControlError } from '@visor/shared/responses';
import { planningEvent } from '@visor/shared/todos/planning';
import type { LinkedPlanning } from '@visor/shared/todos/planning';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { CalendarDoc, publicCalendarEvent } from '~/server/calendar/documents';
import type { ResolveCronContext } from '~/server/crons/chat';
import { CronsDoc } from '~/server/crons/documents';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { publicTodo, todoLinks, TodoListDoc } from '~/server/todos/documents';
import { BoardDoc, ItemDoc, ticketId } from '~/server/workflow/documents';

import { eventContext, serializeContext, todoContext } from './content';
import type { ConversationContext } from './content';

const readSources = async (options: FeatureContext, context: Context) => {
  const reader = options.harness();
  const root = options.root().id;

  const [list, calendar] = await Promise.all([
    reader.snapshot(TodoListDoc, root, context),
    reader.snapshot(CalendarDoc, root, context),
  ]);

  return { todos: list?.todos ?? {}, events: calendar?.events ?? {} };
};

const readConversation = async (
  options: FeatureContext,
  key: string,
  owner: OwnerPrincipal,
  context: Context,
) => {
  const reader = options.harness();
  const board = await reader.snapshot(BoardDoc, options.root().id, context);
  const id = ticketId(board, key);
  const item = id ? (await reader.snapshot(ItemDoc, id, context))?.item : undefined;

  if (!item || item.owner.id !== owner.id) {
    throw new WorkflowControlError('invalid-request', 'Linked conversation is unavailable.');
  }

  return item;
};

const linkedSources = async (
  options: FeatureContext,
  key: string,
  owner: OwnerPrincipal,
  context: Context,
) => {
  const [conversation, stored] = await Promise.all([
    readConversation(options, key, owner, context),
    readSources(options, context),
  ]);

  const linked = todoLinks(stored.todos);
  const admittedEvents = new Set(conversation.planningSources?.eventIds);
  const ownedEvents = Object.values(stored.events).filter((event) => event.owner.id === owner.id);

  const directEvents = ownedEvents.filter(
    (event) => event.links?.conversationKeys?.includes(key) || admittedEvents.has(event.id),
  );

  const directEventIds = new Set(directEvents.map((event) => event.id));

  // Schedules, events and the chat links every occurrence carries name a repeating todo, and mean
  // the occurrence open now, once.
  const named = new Set(
    [
      ...(conversation.planningSources?.todoIds ?? []),
      ...directEvents.flatMap((event) => event.links?.todoIds ?? []),
      ...Object.values(stored.todos).flatMap((todo) =>
        todo.conversationKeys?.includes(key) ? [todo.id] : [],
      ),
    ].flatMap((id) => linked(id)?.id ?? []),
  );

  // A todo's workflow runs under its local task's id, so that run sees the todo too.
  const todos = Object.values(stored.todos)
    .filter((todo) => todo.owner.id === owner.id && (todo.workflow === key || named.has(todo.id)))
    .slice(0, 100)
    .map(publicTodo);

  const ids = new Set(todos.map((todo) => todo.id));

  const events = ownedEvents
    .filter(
      (event) =>
        directEventIds.has(event.id) ||
        event.links?.todoIds?.some((id) => ids.has(linked(id)?.id ?? id)),
    )
    .slice(0, 100)
    .map(publicCalendarEvent);

  return { todos, events };
};

const planningSummary = ({
  todos,
  events,
}: Awaited<ReturnType<typeof linkedSources>>): LinkedPlanning => ({
  todos: todos.map((todo) => ({
    id: todo.id,
    title: todo.title,
    dueAt: todo.dueAt,
    completed: Boolean(todo.completedAt),
  })),
  events: events.map(planningEvent),
});

const referencedSources = (
  stored: Awaited<ReturnType<typeof readSources>>,
  references: CronContext,
  owner: OwnerPrincipal,
) => {
  const linked = todoLinks(stored.todos);

  // A schedule made from a repeating todo follows its series to the occurrence still open.
  const todos = (references.todoIds ?? []).map((id) => {
    const todo = linked(id);

    if (!todo || todo.owner.id !== owner.id || todo.completedAt) {
      throw new WorkflowControlError(
        'invalid-request',
        'A linked todo was completed, removed, or is unavailable.',
      );
    }

    return todoContext(publicTodo(todo));
  });

  const events = (references.eventIds ?? []).map((id) => {
    const event = Object.hasOwn(stored.events, id) ? stored.events[id] : undefined;

    if (!event || event.owner.id !== owner.id) {
      throw new WorkflowControlError(
        'invalid-request',
        'A linked event was removed or is unavailable.',
      );
    }

    return eventContext(event);
  });

  return { todos, events };
};

const resolveCronContext = async (
  options: FeatureContext,
  references: CronContext,
  owner: OwnerPrincipal,
  signal?: AbortSignal,
): ReturnType<ResolveCronContext> => {
  const context = signal ? withAbortSignal(signal, options.context) : options.context;

  try {
    const stored = await readSources(options, context);
    const sources = referencedSources(stored, references, owner);

    const conversations: ConversationContext[] = await Promise.all(
      (references.conversationKeys ?? []).map(async (key) => {
        const item = await readConversation(options, key, owner, context);

        return {
          key,
          title: item.summary,
          body: item.description.slice(0, 2000),
          status: item.status,
          truncated: item.description.length > 2000,
        };
      }),
    );

    signal?.throwIfAborted();

    return { status: 'ready', text: serializeContext({ ...sources, conversations }) };
  } catch (error) {
    if (error instanceof WorkflowControlError) return { status: 'skip', reason: error.message };

    throw error;
  }
};

export const createPlanningContext = (options: FeatureContext) => ({
  read: async (key: string, owner: OwnerPrincipal, context = options.context) =>
    planningSummary(await linkedSources(options, key, owner, context)),
  resolveCron: ((references, owner, { signal }) =>
    resolveCronContext(options, references, owner, signal)) satisfies ResolveCronContext,
  forAgent: async (key: string, owner: OwnerPrincipal, context: Context) => {
    const { todos, events } = await linkedSources(options, key, owner, context);

    return serializeContext(
      {
        todos: todos.slice(0, 20).map(todoContext),
        events: events.slice(0, 20).map(eventContext),
        conversations: [],
      },
      todos.length > 20 || events.length > 20,
    );
  },
  retainedConversations: async () => {
    const [{ todos, events }, crons] = await Promise.all([
      readSources(options, options.context),
      options.harness().snapshot(CronsDoc, options.root().id, options.context),
    ]);

    return new Set([
      ...Object.values(todos).flatMap((todo) => todo.conversationKeys ?? []),
      ...Object.values(events).flatMap((event) => event.links?.conversationKeys ?? []),
      ...Object.values(crons?.crons ?? {}).flatMap((cron) => cron.context?.conversationKeys ?? []),
    ]);
  },
});

export type PlanningContext = ReturnType<typeof createPlanningContext>;
