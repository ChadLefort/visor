import { expect, it } from 'bun:test';

import { createPresence } from './presence';

it('keeps what open pages show until they go quiet, or stop saying for 45 seconds', () => {
  let now = 0;
  const presence = createPresence(() => now);

  presence.report({ page: 'phone-page', conversation: 'chat-1', desktopFocused: false });
  presence.report({ page: 'desk-page', desktopFocused: true });

  expect([...presence.viewing()]).toEqual(['chat-1']);
  expect(presence.desktopFocused()).toBe(true);

  // The desk's page goes to the background; the phone keeps saying.
  presence.report({ page: 'desk-page', desktopFocused: false });
  expect(presence.desktopFocused()).toBe(false);

  now = 30_000;
  presence.report({ page: 'phone-page', conversation: 'chat-2', desktopFocused: false });
  expect([...presence.viewing()]).toEqual(['chat-2']);

  now = 80_000;
  expect(presence.viewing().size).toBe(0);
});

it('holds no more than 32 pages, so a flood of made-up ones can’t grow it', () => {
  const presence = createPresence(() => 0);

  for (let index = 0; index < 40; index++) {
    presence.report({
      page: `page-${index}0000`,
      conversation: `chat-${index}`,
      desktopFocused: false,
    });
  }

  expect(presence.viewing().size).toBe(32);
});
