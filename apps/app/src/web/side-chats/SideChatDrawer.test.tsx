/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { SideChatDrawer } from './SideChatDrawer';

test('says the side chat is opening while its chat is still being read', async () => {
  await renderWebComponent(<SideChatDrawer chatKey="chat-side" />, {
    handleRequest: (request) => {
      if (new URL(request.url).pathname.startsWith('/api/tickets/chat-side')) {
        return new Promise<Response>(() => {});
      }
    },
  });

  expect(screen.getByRole('status', { name: 'Opening the side chat' })).toBeTruthy();
});
