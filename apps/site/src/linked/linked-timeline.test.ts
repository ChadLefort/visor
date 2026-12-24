import { expect, test } from 'bun:test';

import { LINKED_LOOP, LINKED_REST, linkedAt } from './linked-timeline';

const times = Array.from({ length: LINKED_LOOP / 0.05 }, (_, step) => step * 0.05);

test('a page is there before anything goes to it, and the pull request comes after the chat', () => {
  for (const t of times) {
    const { on, hop, opened } = linkedAt(t);

    if (on !== 'ticket' && !hop) expect(opened[on]).toBe(1);

    if (opened['pull request'] > 0) expect(opened.chat).toBe(1);
  }
});

test('it goes from each page to another one, and ends in the chat with all three open', () => {
  for (const t of times) {
    const { hop } = linkedAt(t);

    if (hop) expect(hop.from).not.toBe(hop.to);
  }

  expect(linkedAt(LINKED_REST)).toMatchObject({
    on: 'chat',
    hop: undefined,
    opened: { chat: 1, 'pull request': 1 },
  });
});

test('each page stays up long enough to read', () => {
  const shown = new Map<string, number>();

  for (const t of times) {
    const { told } = linkedAt(t);

    shown.set(told, (shown.get(told) ?? 0) + 0.05);
  }

  expect(shown.size).toBe(5);

  for (const [told, time] of shown) expect(time).toBeGreaterThan(told.split(' ').length / 4);
});
