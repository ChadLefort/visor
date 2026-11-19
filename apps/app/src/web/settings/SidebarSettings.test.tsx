/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';

it('a switch takes its view out of the Mac menu before the server answers, while the order waits for Save', async () => {
  const settings = fakeSettings();

  const { user, clickText, menu } = await renderSettings(
    '/settings/sidebar',
    settings.handleRequest,
  );

  const todos = await screen.findByRole<HTMLInputElement>('switch', { name: 'Show Todos' });
  // The views the page offers, as the Mac app's Go menu lists them.
  const rail = () => menu.views.at(-1) ?? [];

  await waitFor(() => expect(rail()).toContain('todos'));
  settings.hold();
  await user.click(todos);

  expect(todos.checked).toBe(false);
  await waitFor(() => expect(rail()).not.toContain('todos'));
  expect(rail()).toContain('calendar');
  expect(document.querySelector('.settings-save')).toBeNull();

  settings.release();
  await waitFor(() => expect(settings.snapshot().settings.sidebarOff).toEqual(['todos']));
  expect(rail()).not.toContain('todos');
  expect(document.querySelector('.settings-save')).toBeNull();

  await clickText('.rail-actions button', 'Add divider');
  await waitFor(() =>
    expect(document.querySelector('.settings-save-status')?.textContent).toBe(
      'Unsaved: Rail order',
    ),
  );
});
