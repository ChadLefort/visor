/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';

import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';
import { settingsDashboard } from '../Settings.fixture';

const answer = (request: Request) =>
  fakeSettings().handleRequest(request) ??
  (new URL(request.url).pathname === '/api/error-reports'
    ? Response.json({ state: 'off' })
    : undefined);

const NOTES = 'https://github.com/ChadLefort/visor/releases/tag/v0.2.0';

it('Updates names a newer release with its notes, and how Homebrew gets it', async () => {
  await renderSettings('/settings/advanced', answer, {
    ...settingsDashboard,
    newRelease: {
      title: 'Version 0.2.0 is out',
      url: NOTES,
      command: 'brew upgrade --cask visor',
    },
  });

  const notes = await screen.findByRole<HTMLAnchorElement>('link', { name: 'Release notes' });

  expect(notes.href).toBe(NOTES);
  expect(notes.closest('p')?.textContent).toBe(
    'Version 0.2.0 is out. Update with brew upgrade --cask visor. Release notes',
  );
});

it('Updates has only its switch while no release is newer', async () => {
  await renderSettings('/settings/advanced', answer);

  await screen.findByRole('switch', { name: /^Say when a new version is out/ });
  expect(screen.queryByRole('link', { name: 'Release notes' })).toBeNull();
});
