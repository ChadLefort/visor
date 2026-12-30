/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { RemoveSelected } from './RemoveSelected';

const orchestrator: Ticket = {
  ...generalTicket,
  key: 'chat-split',
  kind: 'chat',
  runs: [
    {
      key: 'chat-run',
      title: 'Note from Studio',
      state: 'handed-back',
      instance: { url: 'https://studio.example.test', name: 'Studio', key: 'chat-there' },
    },
  ],
};

test("a chat whose runs couldn't be read stays until they are", async () => {
  await renderWebComponent(
    <RemoveSelected items={[{ ticket: orchestrator, pinned: false }]} onClose={() => {}} />,
    {
      dashboard: { ...dashboard, chats: [orchestrator] },
      handleRequest: (request) =>
        new URL(request.url).pathname === '/api/tickets/chat-split/remove'
          ? Response.json({ error: 'The runs are away.' }, { status: 409 })
          : undefined,
    },
  );

  expect(await screen.findByText('The runs are away.')).toBeTruthy();
  expect(screen.getByRole('button', { name: /^Remove/ })).toHaveProperty('disabled', true);
});
