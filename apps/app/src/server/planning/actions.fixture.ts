import { randomUUID } from 'node:crypto';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PlanningSource } from '@visor/shared/planning';
import { newChatKey } from '@visor/shared/tasks/local-tasks';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { CALENDAR_OWNER, openCalendarFixture } from '@/server/calendar/calendar.fixture';
import { CalendarDoc } from '@/server/calendar/documents';
import { publicTodo, type StoredTodo, TodoListDoc } from '@/server/todos/documents';
import { BoardDoc, ItemDoc, type StoredItem } from '@/server/workflow/documents';

import { createPlanningActions } from './actions';

export const planningOwner = CALENDAR_OWNER;
export const otherPlanningOwner = { ...planningOwner, id: 'other-owner' };
export const chatKey = () => newChatKey();

export const openPlanningFixture = async () => {
  const fixture = await openCalendarFixture();
  const { harness, root } = fixture;
  const context = BACKGROUND_CONTEXT;

  const planning = createPlanningActions({
    harness: () => harness,
    root: () => root,
    owner: planningOwner,
    context,
  });

  const createTodo = (fields: Partial<StoredTodo> = {}) =>
    root.commit(async (tx) => {
      const todo: StoredTodo = {
        id: `todo-${randomUUID()}`,
        revision: 0,
        title: 'A to-do',
        notes: 'To-do reference notes',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        owner: planningOwner,
        ...fields,
      };

      const doc = await tx.doc(TodoListDoc, root.id);

      doc.todos[todo.id] = todo;
      doc.order.push(todo.id);

      return publicTodo(todo);
    }, context);

  const createConversation = (key = chatKey(), owner: OwnerPrincipal = planningOwner) =>
    root.commit(async (tx) => {
      const conversation = await tx.createConversation({ ownership: { kind: 'ownerless' } });

      const item: StoredItem = {
        key,
        conversationId: conversation.id,
        owner,
        source: 'local',
        kind: 'chat',
        summary: 'Existing conversation',
        description: 'Private conversation body',
        mode: 'manual',
        status: 'waiting',
        stage: 'research',
        results: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };

      (await tx.doc(ItemDoc, conversation.id)).item = item;
      (await tx.doc(BoardDoc, root.id)).tickets[key] = conversation.id;

      return { key, id: conversation.id };
    }, context);

  // What admitting a chat with this source does inside its commit.
  const admitLink = (source: PlanningSource, key = chatKey(), owner?: OwnerPrincipal) => {
    const link = planning.linkAdmittedChat(source, owner);

    return root.commit(async (tx) => {
      await link(tx, key);

      return key;
    }, context);
  };

  // A to-do's or event's stored revision and conversation links.
  const links = async (source: PlanningSource) => {
    if (source.kind === 'todo') {
      const todo = (await harness.snapshot(TodoListDoc, root.id, context))?.todos[source.id];

      return { revision: todo?.revision, conversationKeys: todo?.conversationKeys ?? [] };
    }

    const event = (await harness.snapshot(CalendarDoc, root.id, context))?.events[source.id];

    return { revision: event?.revision, conversationKeys: event?.links?.conversationKeys ?? [] };
  };

  return { ...fixture, planning, createTodo, createConversation, admitLink, links };
};
