/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { createRoute } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import type { GoogleSettingsView } from '@visor/shared/integrations/google';

import { unsetConnector } from '~/web/connectors/connectors-unset.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { ConnectorSearchSchema } from './connector-search';
import { ConnectorsPanel } from './ConnectorsPanel';

const REFUSED: GoogleSettingsView = {
  credentialsSet: true,
  status: { connected: false, error: 'Google turned down the saved login.' },
  connection: { state: 'error', text: "Can't sign in" },
  facts: [],
};

it('a broken login says why on top, and Fix it opens it ready for a new one', async () => {
  const { user, router } = await renderWebComponent(<ConnectorsPanel />, {
    route: '/bot/connectors',
    routes: (root) => [
      createRoute({
        getParentRoute: () => root,
        path: '/bot/connectors',
        validateSearch: ConnectorSearchSchema,
      }),
    ],
    handleRequest: async (request) =>
      new URL(request.url).pathname === '/api/google'
        ? Response.json(REFUSED)
        : unsetConnector(request),
  });

  const problem = within(await screen.findByRole('alert'));

  expect(problem.getByText('Google turned down the saved login.')).toBeTruthy();
  await user.click(problem.getByRole('button', { name: 'Fix it' }));

  const dialog = within(await screen.findByRole('dialog', { name: 'Google' }));

  expect(dialog.getByRole('textbox', { name: 'Login' })).toBeTruthy();
  expect(router.state.location.search).toEqual({ connector: 'google' });

  await user.click(dialog.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(router.state.location.search).toEqual({});
});
