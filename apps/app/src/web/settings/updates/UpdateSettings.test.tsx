/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { fireEvent, screen } from '@testing-library/react';
import { UPDATE_WORDS } from '@visor/shared/build/new-release';
import type { MachineState, Updates } from '@visor/shared/build/new-release';

import { UPDATES_KEY } from '../instances/link-keys';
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

  const notes = await screen.findByRole<HTMLAnchorElement>('link', { name: "What's new" });

  expect(notes.href).toBe(NOTES);
  expect(notes.closest('p')?.textContent).toBe(
    "Version 0.2.0 is out. Update with brew upgrade --cask visor. What's new",
  );
});

it('Updates has only its switch while no release is newer', async () => {
  await renderSettings('/settings/advanced', answer);

  await screen.findByRole('switch', { name: /^Say when a new version is out/ });
  expect(screen.queryByRole('link', { name: "What's new" })).toBeNull();
});

const viewOf = (state: MachineState, note: string, progress?: number): Updates => ({
  running: state === 'updating',
  summary: { complete: false, title: 'Update failed', detail: 'Visor isn’t on it yet.' },
  machines: [{ url: '', state, note, progress }],
});

const NEWER = { title: 'Version 0.2.0 is out', url: NOTES, update: 'one' } as const;

it('Updates says ahead that an app like the one on Windows closes for it', async () => {
  const updating = (request: Request) =>
    new URL(request.url).pathname === '/api/updates'
      ? Response.json(viewOf('updating', 'Installing 0.2.0', 85))
      : answer(request);

  const dashboard = { ...settingsDashboard, newRelease: NEWER };
  const inBrowser = await renderSettings('/settings/advanced', updating, dashboard);

  expect(await screen.findByText('Installing 0.2.0')).toBeDefined();
  expect(screen.queryByText(UPDATE_WORDS.closes)).toBeNull();
  inBrowser.unmount();

  await renderSettings('/settings/advanced', updating, dashboard, {
    capabilities: { notifications: true, windowLook: false, frame: false, background: false },
    restartBackend: () => {},
  });
  expect(await screen.findByText(UPDATE_WORDS.closes)).toBeDefined();
});

it('Updates starts an update, and says how it goes and why it failed', async () => {
  let view = viewOf('behind', 'Visor 0.1.0');

  const updating = (request: Request) => {
    if (new URL(request.url).pathname !== '/api/updates') return answer(request);

    if (request.method === 'POST') {
      view = viewOf('updating', 'Downloading 0.2.0, 43%', 35);
    }

    return Response.json(view);
  };

  const { queryClient } = await renderSettings('/settings/advanced', updating, {
    ...settingsDashboard,
    newRelease: { ...NEWER, command: 'brew' },
  });

  fireEvent.click(await screen.findByRole('button', { name: 'Update' }));
  expect(await screen.findByText('Downloading 0.2.0, 43%')).toBeDefined();
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('35');
  expect(screen.getByRole('button', { name: 'Updating…' }).hasAttribute('disabled')).toBe(true);
  expect(screen.queryByText('brew')).toBeNull();

  view = viewOf('failed', 'Couldn’t update: No room.', 35);
  await queryClient.invalidateQueries({ queryKey: UPDATES_KEY });
  expect(await screen.findByText('Couldn’t update: No room.')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Update' }).hasAttribute('disabled')).toBe(false);
});
