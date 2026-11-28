/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import type { ContextBurden } from '@visor/shared/context-burden';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { ContextBurdenList } from './ContextBurden';

// Twelve sections, largest first, so four are past the ones shown to start.
const items = Array.from({ length: 12 }, (_, index) => ({
  label: `Section ${index + 1}`,
  tokens: 1200 - index * 100,
}));

const burden: ContextBurden = {
  tokens: 7800,
  parts: [{ label: 'Instructions', tokens: 7800, items }],
};

const labels = () =>
  [...document.querySelectorAll('.burden-items .burden-label')].map((label) => label.textContent);

test('lists the largest items, and the rest once asked, then goes back', async () => {
  const { user } = await renderWebComponent(<ContextBurdenList ticketKey="chat-1" />, {
    handleRequest: (request) =>
      new URL(request.url).pathname === '/api/tickets/chat-1/context-burden'
        ? Response.json(burden)
        : Response.json({}),
  });

  await user.click(await screen.findByRole('button', { name: /Instructions/u }));
  expect(labels()).toEqual(items.slice(0, 8).map((item) => item.label));

  // The rest's tokens show beside how many there are: 400 + 300 + 200 + 100.
  const more = screen.getByRole('button', { name: /4 more/u });

  expect(more.textContent).toBe('4 more1K');
  await user.click(more);
  expect(labels()).toEqual(items.map((item) => item.label));

  await user.click(screen.getByRole('button', { name: 'Show fewer' }));
  expect(labels()).toHaveLength(8);
});
