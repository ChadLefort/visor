/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';

import { archivedBackend } from '@/web/archive/archived-backend.fixture';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { Board } from './Board';
import { dashboard, generalTicket } from './test-fixtures';

it('lists archived tickets under the lanes, folded until opened', async () => {
  const shipped = {
    ...generalTicket,
    key: 'PROJ-7',
    source: 'jira' as const,
    summary: 'Ship the chamber doors',
    status: 'completed' as const,
    archivedAt: '2026-11-01T09:00:00.000Z',
  };

  const archived = archivedBackend([shipped]);
  const tickets = { ...dashboard, archivedCount: 3, archivedTickets: 1 };

  const { user } = await renderWebComponent(<Board dashboard={tickets} onSelect={() => {}} />, {
    route: '/board',
    dashboard: tickets,
    handleRequest: (request) => archived.handle(request),
  });

  const toggle = await screen.findByRole('button', { name: /^Archived/ });

  expect(toggle.textContent).toContain('1');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  await user.click(toggle);

  const list = await screen.findByRole('grid', { name: 'Archived tickets' });

  await waitFor(() => expect(within(list).getByText('Ship the chamber doors')).toBeDefined());
});
