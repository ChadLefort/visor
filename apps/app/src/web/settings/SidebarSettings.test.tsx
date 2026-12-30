/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';

it('a switch hides its view before the server answers, while the order waits for Save', async () => {
  const settings = fakeSettings();

  const { user, clickText, shownViews } = await renderSettings(
    '/settings/sidebar',
    settings.handleRequest,
  );

  const todos = await screen.findByRole<HTMLInputElement>('switch', { name: 'Show Todos' });

  await waitFor(() => expect(shownViews()).toContain('todos'));
  settings.hold();
  await user.click(todos);

  expect(todos.checked).toBe(false);
  await waitFor(() => expect(shownViews()).not.toContain('todos'));
  expect(shownViews()).toContain('calendar');
  expect(document.querySelector('.settings-save')).toBeNull();

  settings.release();
  await waitFor(() => expect(settings.snapshot().settings.sidebarOff).toEqual(['todos']));
  expect(shownViews()).not.toContain('todos');
  expect(document.querySelector('.settings-save')).toBeNull();

  await clickText('.reorder-actions button', 'Add divider');
  await waitFor(() =>
    expect(document.querySelector('.settings-save-status')?.textContent).toBe(
      'Unsaved: Rail order',
    ),
  );
});
