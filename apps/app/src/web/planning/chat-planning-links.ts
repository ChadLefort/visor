import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import {
  type LinkedPlanning,
  PlanningEventSchema,
  PlanningTodoSchema,
} from '@visor/shared/planning';
import type { Todo } from '@visor/shared/todo-list';
import * as z from 'zod/mini';

import { CALENDAR_KEY, linkEventChat } from '@/web/calendar/hooks';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { confirmInto, useOptimisticChanges } from '@/web/shared/useOptimisticChanges';
import { currentTodo, placeTodo } from '@/web/todos/data';
import { linkTodoChat } from '@/web/todos/hooks';

import { invalidatePlanning, planningKey, planningOptions } from './queries';

/** A to-do or event linked to a running chat or taken off it. */
const PlanningLinkChangeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('todo'), item: PlanningTodoSchema, set: z.boolean() }),
  z.object({ kind: z.literal('event'), item: PlanningEventSchema, set: z.boolean() }),
]);

type PlanningLinkChange = z.infer<typeof PlanningLinkChangeSchema>;

// The chat's linked to-dos and events as they read once the change is made.
const replanned = (planning: LinkedPlanning, change: PlanningLinkChange): LinkedPlanning => {
  if (change.kind === 'todo') {
    const others = planning.todos.filter((todo) => todo.id !== change.item.id);

    return { ...planning, todos: change.set ? [...others, change.item] : others };
  }

  const others = planning.events.filter((event) => event.id !== change.item.id);

  return { ...planning, events: change.set ? [...others, change.item] : others };
};

const NOTHING: LinkedPlanning = { todos: [], events: [] };

const withTodo = (dashboard: Dashboard, todo: Todo): Dashboard => ({
  ...dashboard,
  todos: dashboard.todos?.map((item) => (item.id === todo.id ? todo : item)),
});

/**
 * A running chat's to-dos and events, each link shown at once and written to its to-do or event
 * behind it, and rolled back with a toast if that's refused.
 */
export const useChatPlanningLinks = (key: string) => {
  const client = useQueryClient();
  const linked = useQuery(planningOptions(key));

  // A to-do goes back whole from the revision the dashboard has, which the last change confirmed.
  const send = async (change: PlanningLinkChange): Promise<Todo | undefined> => {
    if (change.kind === 'event') {
      await linkEventChat(change.item.id, key, change.set);

      return undefined;
    }

    // One completed long ago isn't in the dashboard, so it's read by id.
    const todo = await currentTodo(client, change.item.id);

    if (!todo) throw new Error('That to-do is no longer listed.');

    const linkedTodo = await linkTodoChat(todo, key, change.set);

    placeTodo(client, { id: todo.id, todo: linkedTodo, before: todo });

    return linkedTodo;
  };

  const { pending, push } = useOptimisticChanges({
    mutationKey: ['planning-links', key],
    schema: PlanningLinkChangeSchema,
    send,
    confirm: (queries, change, todo) =>
      Promise.all([
        confirmInto<LinkedPlanning>(queries, planningKey(key), (planning) =>
          replanned(planning, change),
        ),
        todo &&
          confirmInto<Dashboard>(queries, DASHBOARD_KEY, (dashboard) => withTodo(dashboard, todo)),
      ]),
    failed: ({ item, set }) => (set ? `link ${item.title}` : `remove the link to ${item.title}`),
    retry: true,
    refresh: (queries) =>
      Promise.all([
        invalidatePlanning(queries),
        queries.invalidateQueries({ queryKey: CALENDAR_KEY }),
        refreshDashboard(queries, { streamed: true }),
      ]),
  });

  // Until the chat's own read lands, what's being linked still shows.
  const planning = linked.data ?? (pending.length ? NOTHING : undefined);

  return { planning: planning && pending.reduce(replanned, planning), change: push };
};

export type ChatPlanningLinks = ReturnType<typeof useChatPlanningLinks>;
