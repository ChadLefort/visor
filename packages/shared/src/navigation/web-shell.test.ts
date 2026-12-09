import { expect, it } from 'bun:test';

import { itemPage } from './web-shell';

it('opens a project’s chat under Projects, any other chat under Chat and a ticket under Development', () => {
  expect(itemPage({ key: 'chat-1', kind: 'chat', repository: '/work/homelab' })).toBe(
    '/projects/chat-1',
  );
  expect(itemPage({ key: 'chat-1', kind: 'chat' })).toBe('/chat/chat-1');
  expect(itemPage({ key: 'PROJ-1', kind: 'coding', repository: '/work/homelab' })).toBe(
    '/development/PROJ-1',
  );
  expect(itemPage({ key: 'PROJ-1' })).toBe('/development/PROJ-1');
});
