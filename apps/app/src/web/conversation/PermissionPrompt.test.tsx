/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { PermissionPrompt } from './PermissionPrompt';

const permission = {
  id: 'ask-1',
  title: 'Run ls?',
  options: [
    { id: 'allow', label: 'Allow once' },
    { id: 'reject', label: 'Reject' },
  ],
};

const open = (request = permission) => {
  const bodies: unknown[] = [];

  const view = renderComponent(<PermissionPrompt ticketKey="PROJ-1" permission={request} />, {
    handleRequest: async (req) => {
      if (req.method !== 'POST' || !req.url.endsWith('/api/tickets/PROJ-1/permission')) {
        return undefined;
      }

      bodies.push(await req.json());

      return Response.json({ answered: true });
    },
  });

  return { ...view, bodies };
};

it('lists what the agent offers with a way to decline, and sends the owner choice', async () => {
  const { user, bodies } = open();

  const options = screen.getByRole('listbox', { name: 'Run ls?' });

  expect(
    [...options.querySelectorAll('[role="option"]')].map((option) => option.textContent),
  ).toEqual(['Allow once', 'Reject', 'Decline']);

  await user.click(screen.getByRole('option', { name: 'Allow once' }));
  await waitFor(() => expect(bodies).toEqual([{ id: 'ask-1', optionId: 'allow' }]));
});

it('answers without an option when the owner declines', async () => {
  const { user, bodies } = open();

  await user.click(screen.getByRole('option', { name: 'Decline' }));
  await waitFor(() => expect(bodies).toEqual([{ id: 'ask-1' }]));
});

it('keeps an agent option named decline distinct from the built-in decline', async () => {
  const { user, bodies } = open({
    id: 'ask-2',
    title: 'Delete file?',
    options: [
      { id: 'allow', label: 'Allow' },
      { id: 'decline', label: 'Decline forever' },
    ],
  });

  await user.click(screen.getByRole('option', { name: 'Decline forever' }));
  await waitFor(() => expect(bodies).toEqual([{ id: 'ask-2', optionId: 'decline' }]));
});
