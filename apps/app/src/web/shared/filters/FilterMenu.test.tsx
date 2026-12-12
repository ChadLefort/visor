/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { FilterMenu } from './FilterMenu';
import { FilterMenuFixture } from './FilterMenu.fixture';

const empty = { state: [], repository: [], shown: [], query: 'release' };

const output = () => JSON.parse(document.querySelector('output')?.textContent ?? 'null');

const checked = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitemcheckbox')
    .filter((item) => item.getAttribute('aria-checked') === 'true')
    .map((item) => item.querySelector('[slot=label]')?.textContent);

const setup = () => {
  const view = renderComponent(<FilterMenuFixture />, { wrapper: PreferencesProvider });

  // Each menu clicks its options, as the person with a pointer does.
  const menu = (trigger: HTMLElement) =>
    view.aria.createTester('Menu', { root: trigger, interactionType: 'mouse' });

  const toggle = (tester: ReturnType<typeof menu>, option: string) =>
    tester.toggleOptionSelection({ option, menuSelectionMode: 'multiple', closesOnSelect: false });

  return { ...view, menu, toggle };
};

it('toggles several sidebar filters with the menu left open, then clears them', async () => {
  const { user, menu, toggle } = setup();
  const trigger = screen.getByRole('button', { name: 'Filter conversations' });
  const sidebar = menu(trigger);

  expect(output()).toEqual(empty);
  await sidebar.open();

  const list = sidebar.getMenu();

  if (!list) throw new Error('The sidebar menu did not open.');

  expect(sidebar.getSections()).toHaveLength(2);
  await toggle(sidebar, 'Needs attention');
  expect(output()).toEqual({ ...empty, state: ['attention'] });
  await toggle(sidebar, 'Discord');
  expect(output()).toEqual({ ...empty, state: ['attention', 'discord'] });
  expect(checked(list)).toEqual(['Needs attention', 'Discord']);
  await toggle(sidebar, 'Needs attention');
  expect(output()).toEqual({ ...empty, state: ['discord'] });

  act(() => sidebar.findOption({ indexOrText: 'Working' }).focus());
  await user.keyboard(' ');
  expect(output()).toEqual({ ...empty, state: ['working', 'discord'] });
  await user.keyboard('{Enter}');
  expect(output()).toEqual({ ...empty, state: ['discord'] });
  expect(sidebar.getMenu()).not.toBeNull();
  await user.keyboard('{Escape}');
  expect(sidebar.getMenu()).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(trigger));

  expect(trigger.getAttribute('aria-label')).toBe('Filter conversations: Discord');
  expect(trigger.querySelector('.filter-trigger-count')?.textContent).toBe('1');

  const search = trigger.closest('.sidebar-search');

  if (!(search instanceof HTMLElement)) throw new Error('The sidebar search is missing.');

  await user.click(within(search).getByRole('button', { name: 'Clear filters' }));
  expect(output()).toEqual(empty);
  expect(document.activeElement).toBe(trigger);
  expect(trigger.querySelector('.filter-trigger-count')).toBeNull();
});

it('summarizes the chips it shows and clears them without touching the sidebar', async () => {
  const { user, menu, toggle } = setup();
  const trigger = screen.getByRole('button', { name: /^Show crons/ });
  const chips = menu(trigger);

  await chips.open();
  await toggle(chips, 'Needs attention');
  await toggle(chips, 'Working');
  expect(output()).toEqual({ ...empty, shown: ['attention', 'working'] });
  expect(trigger.textContent).toBe('Needs attention, Working');
  await toggle(chips, 'Discord');
  expect(output()).toEqual({ ...empty, shown: ['attention', 'working', 'discord'] });
  expect(trigger.textContent).toBe('3 selected');
  await chips.close();
  expect(trigger.getAttribute('aria-label')).toBe('Show crons: Needs attention, Working, Discord');

  const control = trigger.closest('.filter-control');

  if (!(control instanceof HTMLElement)) throw new Error('The chips control is missing.');

  await user.click(within(control).getByRole('button', { name: 'Clear filters' }));
  expect(output()).toEqual(empty);
});

it('lists a disabled choice without letting it be picked', async () => {
  const picked: string[][] = [];

  const { user } = renderComponent(
    <FilterMenu
      label="Filter work"
      options={[
        { id: 'alpha', label: 'Alpha', count: 1 },
        { id: 'beta', label: 'Beta', count: 0, disabled: true },
      ]}
      value={[]}
      onChange={(value) => picked.push(value)}
      iconOnly
    />,
    { wrapper: PreferencesProvider },
  );

  await user.click(screen.getByRole('button', { name: 'Filter work' }));

  const beta = screen.getByRole('menuitemcheckbox', { name: /Beta/ });

  expect(beta.getAttribute('aria-disabled')).toBe('true');
  await user.click(beta);
  expect(picked).toEqual([]);
  await user.click(screen.getByRole('menuitemcheckbox', { name: /Alpha/ }));
  expect(picked).toEqual([['alpha']]);
});
