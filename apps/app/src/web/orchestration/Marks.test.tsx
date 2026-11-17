/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/types';

import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { RunHeader, RunTitle } from '@/web/runs/RunHeader';
import { renderWebComponent } from '@/web/testing/render.fixture';

const chat: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: 'chat-tests',
  summary: 'Update the tests',
};

it('marks an orchestrator by its title, and nothing else', async () => {
  await renderWebComponent(
    <>
      <RunHeader ticket={{ ...chat, key: 'chat-loader', lane: 'split' }} />
      <RunTitle ticket={chat} />
    </>,
  );

  expect(screen.getAllByText('Orchestrator')).toHaveLength(1);
});

it('says where a run came from, in the header and the compact title, and opens it', async () => {
  const run = { ...chat, runOf: { key: 'chat-loader', summary: 'Rework the chamber loader' } };

  const { user, router } = await renderWebComponent(
    <>
      <RunHeader ticket={run} />
      <RunTitle ticket={run} />
    </>,
  );

  const links = screen.getAllByRole('button', {
    name: 'Open Rework the chamber loader, which started this run',
  });

  expect(links).toHaveLength(2);
  await user.click(links[0]!);
  await waitFor(() => expect(router.state.location.pathname).toEndWith('/chat-loader'));
});
