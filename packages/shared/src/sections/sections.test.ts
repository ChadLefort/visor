import { expect, test } from 'bun:test';

import { sectionOf } from './sections';

test('a chat outside every project is in Chats', () => {
  expect(sectionOf({ kind: 'chat' })).toBe('chats');
});

test("a chat or ticket in a repository is in that project's section", () => {
  expect(sectionOf({ kind: 'chat', repository: '/work/visor' })).toBe('project:/work/visor');
  expect(sectionOf({ kind: 'coding', repository: '/work/visor' })).toBe('project:/work/visor');
});

test('a ticket with no repository is Unsorted', () => {
  expect(sectionOf({ kind: 'coding' })).toBe('unsorted');
  expect(sectionOf({ kind: 'general' })).toBe('unsorted');
});
