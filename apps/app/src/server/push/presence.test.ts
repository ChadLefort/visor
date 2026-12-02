import { expect, it } from 'bun:test';

import { createPresence } from './presence';

it('keeps what open pages show until they go quiet, or stop saying for 45 seconds', () => {
  let now = 0;
  const presence = createPresence(() => now);

  presence.report({ page: 'phone-page', conversation: 'chat-1' });
  presence.report({ page: 'desk-page', conversation: 'chat-3' });

  expect([...presence.viewing()]).toEqual(['chat-1', 'chat-3']);

  // The desk's page goes to the background; the phone keeps saying.
  presence.report({ page: 'desk-page' });
  expect([...presence.viewing()]).toEqual(['chat-1']);

  now = 30_000;
  presence.report({ page: 'phone-page', conversation: 'chat-2' });
  expect([...presence.viewing()]).toEqual(['chat-2']);

  now = 80_000;
  expect(presence.viewing().size).toBe(0);
});

it('knows a desktop page shows notices while it keeps saying so, whatever it has in view', () => {
  let now = 0;
  const presence = createPresence(() => now);

  expect(presence.notifying()).toBe(false);

  presence.report({ page: 'desktop-page', notifies: true });
  presence.report({ page: 'browser-page', conversation: 'chat-1' });
  expect(presence.notifying()).toBe(true);
  expect([...presence.viewing()]).toEqual(['chat-1']);

  now = 50_000;
  expect(presence.notifying()).toBe(false);

  presence.report({ page: 'desktop-page', notifies: true });
  presence.report({ page: 'desktop-page' });
  expect(presence.notifying()).toBe(false);
});

it('holds no more than 32 pages, so a flood of made-up ones can’t grow it', () => {
  const presence = createPresence(() => 0);

  for (let index = 0; index < 40; index++) {
    presence.report({
      page: `page-${index}0000`,
      conversation: `chat-${index}`,
    });
  }

  expect(presence.viewing().size).toBe(32);
});
