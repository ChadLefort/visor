import { expect, it } from 'bun:test';

import { emptyListText } from './hooks';

it('says why a list is empty', () => {
  expect(emptyListText('chats', 2)).toBe('No other chats.');
  expect(emptyListText('tickets', 0)).toBe('No tickets yet.');
});
