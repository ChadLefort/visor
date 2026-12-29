/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';

import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';

it('is offered only where the backend keeps running after the app quits', async () => {
  const settings = fakeSettings();

  for (const background of [true, false]) {
    const page = await renderSettings(
      '/settings',
      (request) =>
        new URL(request.url).pathname === '/api/background'
          ? Response.json({ available: true, enabled: false })
          : settings.handleRequest(request),
      undefined,
      {
        restartBackend: () => {},
        capabilities: { notifications: false, windowLook: false, frame: false, background },
      },
    );

    await screen.findByRole('link', { name: 'Appearance' });

    expect(screen.queryAllByRole('link', { name: 'Background' })).toHaveLength(background ? 1 : 0);
    page.unmount();
  }
});
