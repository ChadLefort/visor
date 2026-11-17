/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { settingsFixture } from '../fixtures.test-utils';
import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';

const named = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, instanceName: 'Mac M3', instanceIcon: 'apple' as const },
};

it('the short name starts from the name, previews its mark as typed, and saves trimmed', async () => {
  const settings = fakeSettings(named);
  const page = await renderSettings('/settings/instances', settings.handleRequest);
  const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Short name' });

  // Unset, rows make one from the name, which the field offers and the mark shows.
  expect(field.placeholder).toBe('M3');
  expect(screen.getByRole('img', { name: 'On Mac M3' }).textContent).toBe('M3');
  expect(screen.getByText('Up to 5 characters, shown in tight rows.')).not.toBeNull();
  expect(field.maxLength).toBe(5);

  await page.user.type(field, 'Desk ');
  expect(screen.getByRole('img', { name: 'On Mac M3' }).textContent).toBe('Desk');
  await waitFor(() =>
    expect(document.querySelector('.settings-save-status')?.textContent).toBe(
      'Unsaved: Short name',
    ),
  );

  await page.clickText('.settings-save button', 'Save changes');
  await waitFor(() => expect(settings.snapshot().settings.instanceShortName).toBe('Desk'));
});

it("a short name that isn't letters, digits or plain symbols says so", async () => {
  const settings = fakeSettings(named);
  const page = await renderSettings('/settings/instances', settings.handleRequest);
  const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Short name' });

  await page.user.type(field, 'M 3');
  await page.user.tab();

  await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'));
  // The mark keeps the one rows would show, not what can't be saved.
  expect(screen.getByRole('img', { name: 'On Mac M3' }).textContent).toBe('M3');
});
