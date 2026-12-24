import { expect, test } from 'bun:test';

import { generalTicket, task as localTask } from '../home/dashboard.fixture';
import { removeAllNote, removeNote, taskForRemoval } from './removal';
import fixtures from './removal.fixtures.json';
import { TicketSchema } from './ticket';

test.each(fixtures.cases)('says what a removal deletes: %p', ({ tickets, note }) => {
  const items = tickets.map((ticket) => TicketSchema.parse({ ...generalTicket, ...ticket }));
  const [first, ...others] = items;

  expect(first && !others.length ? removeNote(first) : removeAllNote(items)).toBe(note);
});

test('continuing a local task as chat removes the conversation without deleting its task', () => {
  const task = { ...localTask, id: generalTicket.key };

  expect(taskForRemoval(generalTicket, [task])).toBe(task);
  expect(taskForRemoval({ ...generalTicket, kind: 'chat' }, [task])).toBeUndefined();
});
