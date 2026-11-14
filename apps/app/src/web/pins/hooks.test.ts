import { expect, it } from 'bun:test';

import { emptyListText, pinnedKeys } from './hooks';

it('lists the pinned chats and tickets, not projects', () => {
  const pins = [
    { kind: 'item', key: 'chat-1' },
    { kind: 'project', path: '/repo' },
    { kind: 'item', key: 'PROJ-1' },
  ] as const;

  expect(pinnedKeys(pins)).toEqual(new Set(['chat-1', 'PROJ-1']));
  expect(pinnedKeys(undefined).size).toBe(0);
});

it('says why a list is empty', () => {
  expect(emptyListText('chats', true, 2)).toBe('No matching chats.');
  expect(emptyListText('chats', false, 2)).toBe('No other chats.');
  expect(emptyListText('tickets', false, 0)).toBe('No tickets yet.');
});
