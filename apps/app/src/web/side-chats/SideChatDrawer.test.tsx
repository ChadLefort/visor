/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { SideChatDrawer } from './SideChatDrawer';

test('fills the side chat drawer with a full-page alternating skeleton while opening', async () => {
  const { container } = await renderWebComponent(<SideChatDrawer chatKey="chat-side" />, {
    handleRequest: (request) => {
      if (new URL(request.url).pathname.startsWith('/api/tickets/chat-side')) {
        return new Promise<Response>(() => {});
      }
    },
  });

  const loading = screen.getByRole('status', { name: 'Opening the side chat' });

  const sides = [...loading.querySelectorAll('[data-skeleton-role]')].map((node) =>
    node.getAttribute('data-skeleton-role'),
  );

  expect(loading.querySelector('[data-messages-skeleton]')).not.toBeNull();
  expect(sides.length).toBeGreaterThanOrEqual(8);
  expect(sides.every((side, index) => index === 0 || side !== sides[index - 1])).toBe(true);
  expect(container.querySelector('.desktop-run-details')).toBeNull();
});
