/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { BackgroundStatus } from '@visor/shared/background';

import { fakeDesktopBridge } from '@/desktop/bridge.fixture';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { BackgroundSettings } from './BackgroundSettings';

const renderBackground = async (status: BackgroundStatus) => {
  const restarts: unknown[] = [];

  const view = await renderWebComponent(<BackgroundSettings />, {
    desktop: fakeDesktopBridge({ restartBackend: (options) => restarts.push(options) }),
    handleRequest: async (request) =>
      new URL(request.url).pathname === '/api/background' ? Response.json(status) : undefined,
  });

  return { ...view, restarts };
};

it('says by name what changed in the shell since the backend started, and restarts it', async () => {
  const { user, restarts } = await renderBackground({
    available: true,
    enabled: false,
    environment: { added: ['JIRA_API_TOKEN'], removed: [], changed: ['PATH'] },
  });

  expect(
    await screen.findByText(
      'Your shell environment changed since the backend started (added JIRA_API_TOKEN; changed PATH). Restart the backend to apply it.',
    ),
  ).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Restart backend' }));
  expect(restarts).toHaveLength(1);
});

it('says nothing about the shell when nothing changed', async () => {
  await renderBackground({ available: true, enabled: true });

  expect(await screen.findByText('Start Visor when you log in')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Restart backend' })).toBeNull();
});
