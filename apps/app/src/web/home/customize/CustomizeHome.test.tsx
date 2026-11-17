/** @jest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import type { StoredHomeCard } from '@visor/shared/home-cards';

import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { renderSettings } from '@/web/settings/settings-page.fixture';
import { fakeSettings } from '@/web/settings/settings-server.fixture';
import { settingsDashboard } from '@/web/settings/Settings.fixture';

// Saved by a newer build: a server card this build can't show, and a boxed card with a field it
// doesn't know.
const SAVED: StoredHomeCard[] = [
  { id: 'atlas', kind: 'server', system: 'atlas1', x: 0, y: 0, w: 5, h: 4 },
  { id: 'needs', kind: 'needs', x: 5, y: 0, w: 5, h: 6, title: 'Mine' },
  { id: 'todos', kind: 'todos' },
];

test('an edit here keeps the cards a newer build saved, boxes and all', async () => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, homeCards: SAVED },
  });

  const view = await renderSettings('/settings/home', settings.handleRequest, {
    ...settingsDashboard,
    home: { cards: SAVED },
  });

  const grid = await waitFor(() => screen.getByRole('group', { name: 'Cards on Home' }));

  const needs = within(grid).getByRole('button', { name: /^Needs you/ });

  act(() => needs.focus());
  await view.user.keyboard('{ArrowRight}');

  await waitFor(() => expect(settings.saves).toHaveLength(1));
  expect(settings.saves[0]?.settings.homeCards).toEqual([SAVED[0], SAVED[2], SAVED[1]]);
});

test('Reset and then Undo puts back the cards a newer build saved too', async () => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, homeCards: SAVED },
  });

  const view = await renderSettings('/settings/home', settings.handleRequest, {
    ...settingsDashboard,
    home: { cards: SAVED },
  });

  await waitFor(() => screen.getByRole('group', { name: 'Cards on Home' }));
  await view.user.click(screen.getByRole('button', { name: 'Reset' }));
  await waitFor(() => expect(settings.saves).toHaveLength(1));
  await view.user.click(await waitFor(() => screen.getByRole('button', { name: 'Undo' })));
  await waitFor(() => expect(settings.saves).toHaveLength(2));
  expect(settings.saves[1]?.settings.homeCards).toEqual(SAVED);
});
