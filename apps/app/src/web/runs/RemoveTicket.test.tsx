/** @jest-environment happy-dom */
import { expect, mock, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/types';

import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { RemoveTicket } from './RemoveTicket';

const chat: Ticket = { ...generalTicket, key: 'chat-1', kind: 'chat', summary: 'Fix the header' };

// What the server answers when visor couldn't stop the chat's dev servers.
const refusal =
  "Visor couldn't stop the dev servers in /work/fix-header. Visor couldn't run the visor CLI. They may still be running: run visor ports to list them and visor kill with a port to stop one. Try again to remove it anyway.";

test('a Remove that leaves dev servers running says so in the dialog, and the next one removes it', async () => {
  const requests: string[] = [];
  const onOpenChange = mock<(open: boolean) => void>();
  const onRemoved = mock<(key: string) => void>();

  const { user } = await renderWebComponent(
    <RemoveTicket ticket={chat} isOpen onOpenChange={onOpenChange} onRemoved={onRemoved} />,
    {
      handleRequest: (request) => {
        const path = new URL(request.url).pathname;

        if (path !== '/api/tickets/chat-1/remove') return Response.json({});

        requests.push(path);

        return requests.length === 1
          ? Response.json({ error: refusal, code: 'managed-conflict' }, { status: 409 })
          : Response.json({ ok: true });
      },
    },
  );

  await user.click(screen.getByRole('button', { name: 'Remove' }));

  expect(await screen.findByText(refusal)).toBeTruthy();
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(onRemoved).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Remove' }));

  await waitFor(() => expect(onRemoved).toHaveBeenCalledWith('chat-1'));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(requests).toHaveLength(2);
});
