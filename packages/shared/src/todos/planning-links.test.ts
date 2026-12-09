import { expect, it } from 'bun:test';

import * as z from 'zod/mini';

import { CalendarEventEditSchema, CalendarEventSchema, relinkedEvent } from '../calendar/calendar';
import { withChat } from './planning-links';
import links from './planning-links.fixtures.json';
import { linkableTodos, linkedTodo } from './todo-list';

const LinkFieldSchema = z.enum(['conversationKeys', 'todoIds']);

// The iPhone app's TodoLinks, OwnerTodo and VisorEvent.relinked run the same cases.
for (const { name, keys, key, set, expected } of links.withChat) {
  it(`withChat: ${name}`, () => {
    expect(withChat(keys, key, set)).toEqual(expected);
  });
}

for (const { name, id, expected } of links.linkedTodo) {
  it(`linkedTodo: ${name}`, () => {
    expect(linkedTodo(links.todos, id)?.id ?? null).toBe(expected);
  });
}

for (const { name, linked, expected } of links.linkableTodos) {
  it(`linkableTodos: ${name}`, () => {
    expect(linkableTodos(links.todos, linked).map(({ id }) => id)).toEqual(expected);
  });
}

for (const { name, event, field, value, set, expected } of links.relinkedEvent) {
  it(`relinkedEvent: ${name}`, () => {
    expect(
      relinkedEvent(CalendarEventSchema.parse(event), LinkFieldSchema.parse(field), value, set),
    ).toEqual(CalendarEventEditSchema.parse(expected));
  });
}
