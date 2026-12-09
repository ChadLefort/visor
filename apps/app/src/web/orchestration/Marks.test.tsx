/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { RunHeader, RunTitle } from '~/web/runs/RunHeader';
import { renderWebComponent } from '~/web/testing/render.fixture';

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
  await user.click(links[0]);
  await waitFor(() => expect(router.state.location.pathname).toEndWith('/chat-loader'));
});

it("ends a run's origin with its instance's mark when it started on another one", async () => {
  const studio = { url: 'https://studio.example.test', name: 'Studio' };

  const run = {
    ...chat,
    runOf: { key: 'chat-loader', summary: 'Rework the loader', instance: studio },
  };

  await renderWebComponent(<RunHeader ticket={run} />);

  const link = screen.getByRole('button', {
    name: 'Open Rework the loader on Studio, which started this run',
  });

  expect(link.querySelector('.linked-from-text')?.textContent).toBe('Run of Rework the loader');
  expect(link.lastElementChild?.getAttribute('aria-label')).toBe('On Studio');
  expect(link.lastElementChild?.getAttribute('title')).toBe('Studio');
});
