import { expect, it } from 'bun:test';

import { startingTicket } from './saved-starts';

const start = {
  key: 'chat-one',
  chat: { content: 'Write the briefing.', mode: 'folder' as const },
  origin: 'cron' as const,
  startedAt: '2026-12-29T12:00:00.000Z',
};

const run = { title: 'Morning briefing', description: 'Write the briefing.', archives: true };

it('shows a cron that shows only its report by name while its VM starts', () => {
  expect(startingTicket({ ...start, run }, undefined).starting?.message).toBe(
    'Write the briefing.',
  );
  expect(
    startingTicket({ ...start, run: { ...run, reportOnly: true } }, undefined).starting?.message,
  ).toBe('Morning briefing');
});
