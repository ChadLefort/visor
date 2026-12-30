/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import type { HomeCard, HomeUsageCorner } from '@visor/shared/home/home-cards';

import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderSettings } from '~/web/settings/settings-page.fixture';
import { fakeSettings } from '~/web/settings/settings-server.fixture';
import { settingsDashboard } from '~/web/settings/Settings.fixture';

const SAVED: HomeCard[] = [
  { id: 'atlas', kind: 'server', system: 'atlas1', x: 0, y: 0, w: 5, h: 4 },
  { id: 'needs', kind: 'needs', x: 5, y: 0, w: 5, h: 6, title: 'Mine' },
  { id: 'todos', kind: 'todos' },
];

const openWith = async (cards: HomeCard[], usage?: HomeUsageCorner) => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, homeCards: cards, homeUsage: usage },
  });

  const view = await renderSettings('/settings/home', settings.handleRequest, {
    ...settingsDashboard,
    home: { cards, usage },
  });

  const grid = await waitFor(() => screen.getByRole('group', { name: 'Cards on Home' }));

  return { settings, view, grid };
};

test("the first edit writes every card's box, in reading order, keeping what a newer build saved", async () => {
  const { settings, view, grid } = await openWith(SAVED);

  act(() =>
    within(grid)
      .getByRole('button', { name: /^Needs you/ })
      .focus(),
  );
  await view.user.keyboard('{ArrowRight}');

  await waitFor(() => expect(settings.saves).toHaveLength(1));
  expect(settings.saves[0]?.settings.homeCards).toEqual([
    SAVED[0],
    { ...SAVED[1], x: 6 },
    { id: 'todos', kind: 'todos', x: 0, y: 4, w: 4, h: 6 },
  ]);
});

test('a key against the edge of the grid saves nothing, so an untouched Home keeps its layout', async () => {
  const { settings, view, grid } = await openWith(SAVED);

  const server = within(grid).getByRole('button', { name: /^Server/ });

  act(() => server.focus());
  await view.user.keyboard('{ArrowLeft}{ArrowUp}');
  act(() => server.blur());
  act(() => server.focus());
  await view.user.keyboard('{ArrowRight}');

  await waitFor(() => expect(settings.saves).toHaveLength(1));
  expect(settings.saves[0]?.settings.homeCards).toContainEqual({ ...SAVED[0], x: 1 });
});

test('Reset and then Undo puts back the cards as they were', async () => {
  const { settings, view, grid } = await openWith(SAVED);
  const reset = screen.getByRole('button', { name: 'Reset' });

  await view.user.click(reset);
  await waitFor(() => expect(settings.saves).toHaveLength(1));
  expect(settings.saves[0]?.settings.homeCards).toBeUndefined();
  await waitFor(() => expect(reset).toHaveProperty('disabled', true));
  expect(within(grid).queryByRole('button', { name: /^Server/ })).toBeNull();
  await view.user.click(await waitFor(() => screen.getByRole('button', { name: 'Undo' })));
  await waitFor(() => expect(settings.saves).toHaveLength(2));
  expect(settings.saves[1]?.settings.homeCards).toEqual(SAVED);
});

test('the usage ring rests top right and moves to the corner picked', async () => {
  const { settings, view } = await openWith(SAVED);

  expect(screen.getByRole('radio', { name: 'Top right' })).toHaveProperty('checked', true);

  await view.user.click(screen.getByRole('radio', { name: 'Top left' }));

  await waitFor(() => expect(settings.saves).toHaveLength(1));
  expect(settings.saves[0]?.settings.homeUsage).toBe('top-left');
  expect(settings.saves[0]?.settings.homeCards).toEqual(SAVED);
});

test('Reset puts the usage ring back top right, and Undo brings back its corner', async () => {
  const { settings, view } = await openWith(SAVED, 'top-left');

  await view.user.click(screen.getByRole('button', { name: 'Reset' }));
  await waitFor(() => expect(settings.saves).toHaveLength(2));
  expect(settings.saves[1]?.settings.homeUsage).toBeUndefined();
  expect(screen.getByRole('radio', { name: 'Top right' })).toHaveProperty('checked', true);
  await view.user.click(await waitFor(() => screen.getByRole('button', { name: 'Undo' })));
  await waitFor(() => expect(settings.snapshot().settings.homeUsage).toBe('top-left'));
});

test('a Home with only its usage ring moved can still be reset', async () => {
  await openWith([], 'off');

  expect(screen.getByRole('button', { name: 'Reset' })).toHaveProperty('disabled', false);
});
