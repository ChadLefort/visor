/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { RunsInTag } from './RunsInTag';

const chat: Ticket = { ...generalTicket, kind: 'chat', key: 'chat-tests' };

it('names the VM a chat runs in, archived too, and nothing on this computer', async () => {
  const inVm = await renderWebComponent(
    <RunsInTag
      ticket={{
        ...chat,
        workspaceRuntime: 'vm',
        vm: '/repos/bookshop',
        archivedAt: '2026-12-01T10:00:00.000Z',
      }}
    />,
  );

  expect(screen.getByText('bookshop VM')).toBeTruthy();
  inVm.unmount();

  const onHost = await renderWebComponent(<RunsInTag ticket={chat} />);

  expect(onHost.container.textContent).toBe('');
});
