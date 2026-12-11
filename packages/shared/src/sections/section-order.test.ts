import { expect, test } from 'bun:test';

import { moveRow, orderedSections } from './section-order';
import type { Section } from './sections';

const sections: Section[] = [
  { id: 'chats', keys: ['chat-2', 'chat-1'] },
  { id: 'project:/work/visor', keys: ['PROJ-1', 'chat-3'] },
];

test('a row moves within its section and the rest stay as they are', () => {
  expect(moveRow(sections, { key: 'chat-3', target: 'PROJ-1', place: 'before' })).toEqual([
    { id: 'chats', keys: ['chat-2', 'chat-1'] },
    { id: 'project:/work/visor', keys: ['chat-3', 'PROJ-1'] },
  ]);
});

test('a row does not move into another section', () => {
  expect(moveRow(sections, { key: 'chat-3', target: 'chat-1', place: 'after' })).toBeUndefined();
});

const row = (
  key: string,
  minute: number,
  place: { kind?: 'chat' | 'coding'; repository?: string },
) => ({
  key,
  kind: place.kind ?? 'chat',
  ...(place.repository ? { repository: place.repository } : {}),
  createdAt: new Date(Date.UTC(2026, 11, 10, 9, minute)).toISOString(),
});

test('sections go Chats, Unsorted, projects in their order, then other repositories', () => {
  const rows = [
    row('chat-1', 1, {}),
    row('PROJ-1', 2, { kind: 'coding' }),
    row('chat-2', 3, { repository: '/work/clones/api' }),
    row('PROJ-2', 4, { kind: 'coding', repository: '/work/visor' }),
    row('chat-3', 5, { repository: '/work/visor' }),
  ];

  expect(orderedSections(rows, ['/work/site', '/work/visor'], {})).toEqual([
    { id: 'chats', keys: ['chat-1'] },
    { id: 'unsorted', keys: ['PROJ-1'] },
    { id: 'project:/work/site', keys: [] },
    { id: 'project:/work/visor', keys: ['chat-3', 'PROJ-2'] },
    { id: 'project:/work/clones/api', keys: ['chat-2'] },
  ]);
});

test('a row keeps its saved place while it is hidden, and leaves a section it no longer lives in', () => {
  const rows = [
    row('chat-1', 1, {}),
    row('chat-2', 2, {}),
    row('chat-3', 3, { repository: '/work/visor' }),
  ];

  const saved = { chats: ['chat-1', 'archived', 'chat-3', 'chat-2'] };
  const chats = (shown: typeof rows) => orderedSections(shown, [], saved)[0];

  expect(chats(rows)).toEqual({ id: 'chats', keys: ['chat-1', 'chat-2'] });
  expect(chats([...rows, row('archived', 0, {})])).toEqual({
    id: 'chats',
    keys: ['chat-1', 'archived', 'chat-2'],
  });
});
