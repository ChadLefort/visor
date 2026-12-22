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

it('knows which page is in front, and whether a page shows notifications itself, even hidden', () => {
  let now = 0;
  const presence = createPresence(() => now);

  presence.report({ page: 'terminal-1', conversation: 'chat-1' });
  expect(presence.isInFront('terminal-1')).toBe(true);
  expect(presence.isInFront('terminal-2')).toBe(false);
  expect(presence.showsAlerts()).toBe(false);

  presence.report({ page: 'browser-1', alerts: true });
  expect([...presence.viewing()]).toEqual(['chat-1']);

  now = 60_000;
  expect(presence.isInFront('terminal-1')).toBe(false);
  expect(presence.showsAlerts()).toBe(true);

  now = 200_000;
  expect(presence.showsAlerts()).toBe(false);
});
