import { expect, it } from 'bun:test';

import { itemPage } from './web-shell';

it('opens a chat outside every project under Chats, and everything else under Work', () => {
  expect(itemPage({ key: 'chat-1', kind: 'chat' })).toBe('/chat/chat-1');
  expect(itemPage({ key: 'chat-1', kind: 'chat', repository: '/work/homelab' })).toBe(
    '/work/chat-1',
  );
  expect(itemPage({ key: 'PROJ-1', kind: 'coding', repository: '/work/homelab' })).toBe(
    '/work/PROJ-1',
  );
  expect(itemPage({ key: 'PROJ-1' })).toBe('/work/PROJ-1');
});
