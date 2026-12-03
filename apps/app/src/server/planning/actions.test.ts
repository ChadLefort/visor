import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PlanningSource } from '@visor/shared/todos/planning';

import { calendarDraft } from '~/server/calendar/calendar.fixture';

import { chatKey, openPlanningFixture } from './actions.fixture';

const cleanup: (() => Promise<void>)[] = [];
const context = BACKGROUND_CONTEXT;

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

test('admitted chats enforce capacity and revision limits without evicting links', async () => {
  const f = await openPlanningFixture();

  cleanup.push(f.close);

  const keys = Array.from({ length: 20 }, chatKey);
  const todo = await f.createTodo({ conversationKeys: keys });

  const event = await f.actions.createCalendarEvent({
    ...calendarDraft,
    links: { conversationKeys: keys },
  });

  for (const source of [
    { kind: 'todo', id: todo.id },
    { kind: 'event', id: event.id },
  ] as const) {
    await expect(f.admitLink(source)).rejects.toThrow('20 conversation links');
    expect(await f.links(source)).toMatchObject({
      revision: 0,
      conversationKeys: keys,
    });
  }

  const exhausted = await f.createTodo({ revision: Number.MAX_SAFE_INTEGER });

  await expect(f.admitLink({ kind: 'todo', id: exhausted.id })).rejects.toMatchObject({
    code: 'unavailable',
  });
  expect(await f.links({ kind: 'todo', id: exhausted.id })).toMatchObject({
    revision: Number.MAX_SAFE_INTEGER,
    conversationKeys: [],
  });
});

test('an admitted chat links once, inside its own commit', async () => {
  const f = await openPlanningFixture();

  cleanup.push(f.close);

  const todo = await f.createTodo();
  const source: PlanningSource = { kind: 'todo', id: todo.id };
  const key = await f.admitLink(source);

  expect(await f.links(source)).toMatchObject({
    revision: 1,
    conversationKeys: [key],
  });
  await f.admitLink(source, key);
  expect(await f.links(source)).toMatchObject({
    revision: 1,
    conversationKeys: [key],
  });

  // A commit that fails after linking leaves nothing behind.
  await expect(
    f.root.commit(async (tx) => {
      await f.planning.linkAdmittedChat(source)(tx, chatKey());
      throw new Error('Admission failed');
    }, context),
  ).rejects.toThrow('Admission failed');
  expect((await f.links(source)).conversationKeys).toEqual([key]);
});
